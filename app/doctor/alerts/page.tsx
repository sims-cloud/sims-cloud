"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import DoctorNav from "@/app/components/DoctorNav";
import { analyzeInhalerUsage } from "@/lib/inhalerAnalysis";

// ==========================================
// TYPES
// ==========================================

type Patient = {
  id: string;
  full_name: string | null;
};

type Device = {
  id: string;
  patient_id: string;
  device_code: string;
  device_name: string | null;
  remaining_doses: number;
  total_doses: number;
  status: string;
  last_sync: string | null;
  battery_percentage: number | null;
  battery_updated_at: string | null;
};

type Usage = {
  id: number;
  patient_id: string;
  device_id: string;
  used_at: string | null;
  activation_detected: boolean;
};

type AlertType =
  | "high_usage"
  | "low_dose"
  | "low_battery"
  | "offline"
  | "weekly_increase"
  | "daily_spike"
  | "night_usage"
  | "anomaly_detection"
  | "night_pattern_change";

type Severity =
  | "priority"
  | "warning"
  | "information";

type AlertItem = {
  id: string;
  patientId: string;
  patientName: string;
  deviceCode: string;
  type: AlertType;
  title: string;
  description: string;
  severity: Severity;
};

// ==========================================
// SETTINGS
// ==========================================

const DEVICE_OFFLINE_AFTER = 8000;

const DAY = 86400000;

const MALAYSIA_OFFSET = 8 * 60 * 60 * 1000;

const alertCategories: {
  type: AlertType;
  title: string;
  icon: string;
  color: string;
}[] = [
 {
    type: "anomaly_detection",
    title: "Anomaly Detection",
    icon: "✧",
    color: "text-purple-400",
  },
  {
    type: "night_pattern_change",
    title: "Night Pattern Change",
    icon: "☾",
    color: "text-violet-400",
  },
  {
    type: "high_usage",
    title: "High Usage",
    icon: "!",
    color: "text-red-400",
  },
  {
    type: "low_battery",
    title: "Low Battery",
    icon: "▣",
    color: "text-red-400",
  },
  {
    type: "low_dose",
    title: "Low Doses",
    icon: "↓",
    color: "text-amber-400",
  },
  {
    type: "weekly_increase",
    title: "Weekly Increase",
    icon: "↗",
    color: "text-orange-400",
  },
  {
    type: "daily_spike",
    title: "Daily Spike",
    icon: "↑",
    color: "text-orange-400",
  },
  {
    type: "night_usage",
    title: "Night Activity",
    icon: "☾",
    color: "text-violet-400",
  },
  {
    type: "offline",
    title: "Device Offline",
    icon: "×",
    color: "text-slate-400",
  },
];

// ==========================================
// LOAD ACTIVITY RECORDS
// ==========================================

async function loadActivityRecords(
  patientIds: string[],
  now: number
): Promise<Usage[]> {

  if (patientIds.length === 0) {
    return [];
  }

  const startTime =
    Math.floor(
      (now + MALAYSIA_OFFSET) / DAY
    ) * DAY
    - MALAYSIA_OFFSET
    - 29 * DAY;

  const records: Usage[] = [];

  // Load patients in smaller groups
  for (let i = 0; i < patientIds.length; i += 40) {

    const batch = patientIds.slice(i, i + 40);

    let lastId: number | null = null;

    while (true) {

      let query = supabase
        .from("inhaler_usage")
        .select(
          "id, patient_id, device_id, used_at, activation_detected"
        )
        .in("patient_id", batch)
        .eq("activation_detected", true)
        .gte(
          "used_at",
          new Date(startTime).toISOString()
        )
        .lte(
          "used_at",
          new Date(now).toISOString()
        )
        .order("id", { ascending: true })
        .limit(500);

      if (lastId !== null) {
        query = query.gt("id", lastId);
      }

      const { data, error } = await query;

      if (error) throw error;

      if (!data || data.length === 0) {
        break;
      }

      const nextId: number =
        data[data.length - 1].id;

      if (
        !Number.isSafeInteger(nextId) ||
        (lastId !== null && nextId <= lastId)
      ) {
        throw new Error("Invalid usage record ID");
      }

      records.push(...data);

      lastId = nextId;
    }
  }

  return records;
}

// ==========================================
// MAIN PAGE
// ==========================================

export default function DoctorAlertsPage() {

  const router = useRouter();

  const [patients, setPatients] =
    useState<Patient[]>([]);

  const [devices, setDevices] =
    useState<Device[]>([]);

  const [usage, setUsage] =
    useState<Usage[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [message, setMessage] =
    useState("");

  const [currentTime, setCurrentTime] =
    useState(Date.now());

  const [search, setSearch] =
    useState("");

  const [filter, setFilter] =
    useState<AlertType | "all">("all");

  const [refreshKey, setRefreshKey] =
    useState(0);

  const [realtimeConnected, setRealtimeConnected] =
    useState(false);

  const [lastUpdated, setLastUpdated] =
    useState<number | null>(null);

  // ==========================================
  // REALTIME CLOCK
  // ==========================================

  useEffect(() => {

    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => clearInterval(timer);

  }, []);

  const analysisDay = Math.floor(
    (currentTime + MALAYSIA_OFFSET) / DAY
  );

  // ==========================================
  // LOAD DASHBOARD + REALTIME
  // ==========================================

  useEffect(() => {

    let active = true;
    let busy = false;
    let queued = false;

    let doctorId = "";

    let patientIds: string[] = [];

    let channel:
      ReturnType<typeof supabase.channel> | null = null;

    let refreshTimer:
      ReturnType<typeof setTimeout> | undefined;

    // ==========================================
    // LOAD ASSIGNED PATIENT INFORMATION
    // ==========================================

    async function loadDashboard() {

      if (!active || !doctorId) return;

      if (busy) {
        queued = true;
        return;
      }

      busy = true;

      try {

        // GET ASSIGNMENTS

        const assignmentIds = new Set<string>();

        let assignmentOffset = 0;

        while (true) {

          const {
            data: assignments,
            error: assignmentError,
          } = await supabase
            .from("doctor_patients")
            .select("patient_id")
            .eq("doctor_id", doctorId)
            .order("patient_id", {
              ascending: true,
            })
            .range(
              assignmentOffset,
              assignmentOffset + 499
            );

          if (assignmentError) {
            throw assignmentError;
          }

          if (!assignments?.length) break;

          assignments.forEach((item) => {
            assignmentIds.add(item.patient_id);
          });

          assignmentOffset += assignments.length;

          if (!active) return;
        }

        const ids = Array.from(assignmentIds);

        if (!active) return;

        if (ids.length === 0) {

          patientIds = [];

          setPatients([]);
          setDevices([]);
          setUsage([]);
          setMessage("");
          setLastUpdated(Date.now());

          return;
        }

        // GET PATIENTS AND DEVICES

        const patientRecords: Patient[] = [];
        const deviceRecords: Device[] = [];

        for (let i = 0; i < ids.length; i += 40) {

          const batch = ids.slice(i, i + 40);

          const {
            data: patientData,
            error: patientError,
          } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", batch)
            .eq("role", "patient");

          if (patientError) {
            throw patientError;
          }

          patientRecords.push(...(patientData || []));

          let deviceOffset = 0;

          while (true) {

            const {
              data: deviceData,
              error: deviceError,
            } = await supabase
              .from("devices")
              .select(
                "id, patient_id, device_code, device_name, remaining_doses, total_doses, status, last_sync, battery_percentage, battery_updated_at"
              )
              .in("patient_id", batch)
              .order("id", { ascending: true })
              .range(
                deviceOffset,
                deviceOffset + 499
              );

            if (deviceError) {
              throw deviceError;
            }

            if (!deviceData?.length) break;

            deviceRecords.push(...deviceData);

            deviceOffset += deviceData.length;

            if (!active) return;
          }
        }

        if (!active) return;

        const visibleIds = patientRecords.map(
          (patient) => patient.id
        );

        // GET LAST 30 DAYS

        const usageRecords =
          await loadActivityRecords(
            visibleIds,
            Date.now()
          );

        if (!active) return;

        patientIds = visibleIds;

        setPatients(patientRecords);

        setDevices(
          deviceRecords.filter((device) =>
            visibleIds.includes(device.patient_id)
          )
        );

        setUsage(usageRecords);

        setLastUpdated(Date.now());

        setMessage("");

      } catch (error) {

        console.error("Alerts error:", error);

        if (active) {

          setMessage(
            "Unable to load the latest patient alerts. Please refresh."
          );

          setPatients([]);
          setDevices([]);
          setUsage([]);
        }

      } finally {

        busy = false;

        if (active) {
          setLoading(false);
        }

        if (active && queued) {
          queued = false;
          void loadDashboard();
        }
      }
    }

    // ==========================================
    // CONTROL FREQUENT REFRESHES
    // ==========================================

    function scheduleRefresh() {

      if (!active || refreshTimer) return;

      refreshTimer = setTimeout(() => {

        refreshTimer = undefined;

        void loadDashboard();

      }, 500);
    }

    // ==========================================
    // VERIFY DOCTOR ACCOUNT
    // ==========================================

    async function setupAlerts() {

      try {

        setLoading(true);
        setMessage("");

        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!active) return;

        if (!user) {
          router.replace("/login");
          return;
        }

        const {
          data: doctorProfile,
          error: doctorError,
        } = await supabase
          .from("profiles")
          .select("id, role")
          .eq("id", user.id)
          .single();

        if (!active) return;

        if (doctorError || !doctorProfile) {

          setMessage(
            "Unable to verify doctor account."
          );

          setLoading(false);

          return;
        }

        if (doctorProfile.role !== "doctor") {

          router.replace(
            doctorProfile.role === "patient"
              ? "/patient/dashboard"
              : "/login"
          );

          return;
        }

        doctorId = user.id;

        await loadDashboard();

        if (!active) return;

        // ==========================================
        // SUPABASE REALTIME
        // ==========================================

        channel = supabase
          .channel(`doctor-alerts-${doctorId}`)

          // NEW USAGE

          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "inhaler_usage",
            },
            (payload) => {

              const newUsage =
                payload.new as Usage;

              if (
                !active ||
                !patientIds.includes(
                  newUsage.patient_id
                ) ||
                !newUsage.activation_detected ||
                !newUsage.used_at
              ) {
                return;
              }

              setUsage((previous) => {

                const exists = previous.some(
                  (item) => item.id === newUsage.id
                );

                if (exists) return previous;

                return [newUsage, ...previous];
              });

              setLastUpdated(Date.now());

              if (busy) queued = true;
            }
          )

          // UPDATED USAGE

          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "inhaler_usage",
            },
            (payload) => {

              if (
                patientIds.includes(
                  payload.new.patient_id
                )
              ) {
                scheduleRefresh();
              }
            }
          )

          // DEVICE UPDATES

          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "devices",
            },
            (payload) => {

              if (!active) return;

              const updatedDevice =
                payload.new as Device;

              if (
                !patientIds.includes(
                  updatedDevice.patient_id
                )
              ) {

                setDevices((previous) =>
                  previous.filter(
                    (item) =>
                      item.id !== updatedDevice.id
                  )
                );

                return;
              }

              setDevices((previous) => {

                const exists = previous.some(
                  (item) =>
                    item.id === updatedDevice.id
                );

                if (!exists) {
                  return [
                    ...previous,
                    updatedDevice,
                  ];
                }

                return previous.map((item) =>
                  item.id === updatedDevice.id
                    ? { ...item, ...updatedDevice }
                    : item
                );
              });

              setLastUpdated(Date.now());
            }
          )

          // NEW DEVICES

          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "devices",
            },
            (payload) => {

              if (
                patientIds.includes(
                  payload.new.patient_id
                )
              ) {
                scheduleRefresh();
              }
            }
          )

          // ASSIGNMENT CHANGES

          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "doctor_patients",
            },
            () => {
              scheduleRefresh();
            }
          )

          .subscribe((status) => {

            if (!active) return;

            setRealtimeConnected(
              status === "SUBSCRIBED"
            );

            if (status === "SUBSCRIBED") {
              scheduleRefresh();
            }
          });

      } catch (error) {

        console.error("Setup error:", error);

        if (active) {

          setMessage(
            "Unable to initialise alerts."
          );

          setLoading(false);
        }
      }
    }

    void setupAlerts();

    // FALLBACK REFRESH

    const periodicRefresh = setInterval(() => {

      if (
        active &&
        doctorId &&
        document.visibilityState === "visible"
      ) {
        scheduleRefresh();
      }

    }, 60000);

    const handleFocus = () => {
      scheduleRefresh();
    };

    window.addEventListener(
      "focus",
      handleFocus
    );

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_, session) => {

        if (
          active &&
          doctorId &&
          session?.user.id !== doctorId
        ) {

          active = false;

          setPatients([]);
          setDevices([]);
          setUsage([]);

          router.replace("/login");
        }
      }
    );

    // ==========================================
    // CLEANUP
    // ==========================================

    return () => {

      active = false;

      clearInterval(periodicRefresh);

      if (refreshTimer) {
        clearTimeout(refreshTimer);
      }

      window.removeEventListener(
        "focus",
        handleFocus
      );

      subscription.unsubscribe();

      if (channel) {
        void supabase.removeChannel(channel);
      }
    };

  }, [router, refreshKey, analysisDay]);

  // ==========================================
  // GROUP USAGE BY DEVICE
  // ==========================================

  const usageByDevice = useMemo(() => {

    const grouped = new Map<string, Usage[]>();

    for (const item of usage) {

      const key =
        `${item.patient_id}-${item.device_id}`;

      const existing = grouped.get(key);

      if (existing) {
        existing.push(item);
      } else {
        grouped.set(key, [item]);
      }
    }

    return grouped;

  }, [usage]);

  // ==========================================
  // SMART ANALYSIS
  // ==========================================

  const analysisByDevice = useMemo(() => {

    const analyses = new Map<
      string,
      ReturnType<typeof analyzeInhalerUsage>
    >();

    const now = Date.now();

    usageByDevice.forEach((records, key) => {

      analyses.set(
        key,
        analyzeInhalerUsage(records, now)
      );

    });

    return analyses;

  }, [usageByDevice, analysisDay]);

  // ==========================================
  // BUILD ALERTS
  // ==========================================

  const alerts = useMemo<AlertItem[]>(() => {

    const result: AlertItem[] = [];

    const patientMap = new Map(
      patients.map((patient) => [
        patient.id,
        patient,
      ])
    );

    for (const device of devices) {

      const patient =
        patientMap.get(device.patient_id);

      if (!patient) continue;

      const patientName =
        patient.full_name || "Unknown Patient";

      const base = {
        patientId: patient.id,
        patientName,
        deviceCode: device.device_code,
      };

      const key =
        `${patient.id}-${device.id}`;

      const analysis =
        analysisByDevice.get(key);

      // ==========================================
      // 1. HIGH USAGE
      // ==========================================

      if (analysis && analysis.todayCount >= 4) {

        result.push({

          ...base,

          id: `high-${device.id}`,

          type: "high_usage",

          title: "High Usage Review",

          description:
            `${analysis.todayCount} activations ` +
            `recorded today. The prototype ` +
            `review threshold is 4.`,

          severity: "priority",
        });
      }

      // ==========================================
      // 2. LOW BATTERY
      // ==========================================

      const battery = device.battery_percentage;

      if (
        battery !== null &&
        Number.isFinite(battery) &&
        battery >= 0 &&
        battery < 20
      ) {

        result.push({

          ...base,

          id: `battery-${device.id}`,

          type: "low_battery",

          title: "Low Battery",

          description:
            `Last recorded battery level was ` +
            `${battery}%. Last updated: ` +
            formatDateTime(
              device.battery_updated_at
            ) +
            ".",

          severity:
            battery <= 10
              ? "priority"
              : "warning",
        });
      }

      // ==========================================
      // 3. LOW REMAINING DOSES
      // ==========================================

      if (
        Number.isFinite(device.remaining_doses) &&
        device.remaining_doses <= 20
      ) {

        result.push({

          ...base,

          id: `dose-${device.id}`,

          type: "low_dose",

          title: "Low Remaining Doses",

          description:
            `${device.remaining_doses} of ` +
            `${device.total_doses} estimated ` +
            `doses remaining.`,

          severity:
            device.remaining_doses <= 10
              ? "priority"
              : "warning",
        });
      }

      // ==========================================
      // 4. WEEKLY INCREASE
      // ==========================================

      if (
        analysis &&
        analysis.previous7Days > 0 &&
        analysis.last7Days >=
          analysis.previous7Days * 1.5
      ) {

        result.push({

          ...base,

          id: `weekly-${device.id}`,

          type: "weekly_increase",

          title: "Increased Weekly Activity",

          description:
            `Recorded activations increased ` +
            `from ${analysis.previous7Days} ` +
            `to ${analysis.last7Days} ` +
            `(+${analysis.percentageChange}%).`,

          severity: "warning",
        });
      }
// ==========================================
// PERSONALISED ANOMALY DETECTION
// ==========================================

const personal = analysis?.personalAnalysis;
// ==========================================
// COMBINED ANOMALY DETECTION
// STATISTICAL + MACHINE LEARNING
// ==========================================


const ml = analysis?.mlAnalysis;

// Statistical anomaly detection
const statisticalDetected =
  personal?.baselineReady === true &&
  personal.anomalyDetected === true;

// Machine learning anomaly detection
const mlDetected =
  ml?.score != null &&
  ml.status === "Unusual pattern";

// ==========================================
// GENERATE COMBINED ALERT
// ==========================================

if (
  analysis &&
  (statisticalDetected || mlDetected)
) {

  let anomalyTitle = "";
  let anomalyDescription = "";

  // BOTH METHODS DETECTED
  if (
    statisticalDetected &&
    mlDetected &&
    personal &&
    ml &&
    ml.score !== null
  ) {

    anomalyTitle =
      "Anomaly Detection — Both Detected";

    anomalyDescription =
      `Both statistical analysis and machine learning ` +
      `have detected unusual recorded activity. ` +
      `${analysis.todayCount} activations recorded today. ` +
      `Personal baseline: ${personal.personalBaseline}. ` +
      `Adaptive threshold: ${personal.adaptiveThreshold}. ` +
      `ML anomaly score: ${ml.score.toFixed(3)}. ` +
      `Review the patient's recorded activity.`;

  }

  // MACHINE LEARNING ONLY
  else if (
    mlDetected &&
    ml &&
    ml.score !== null
  ) {

    anomalyTitle =
      "Anomaly Detection — ML Anomaly";

    anomalyDescription =
      `Isolation Forest detected an unusual ` +
      `activity pattern. ` +
      `Anomaly score: ${ml.score.toFixed(3)}. ` +
      `Analysis based on ${ml.n} eligible ` +
      `historical days. ` +
      `Review the patient's recorded activity.`;

  }

  // STATISTICAL ONLY
  else if (
    statisticalDetected &&
    personal
  ) {

    anomalyTitle =
      "Anomaly Detection — Statistical Anomaly";

    anomalyDescription =
      `${analysis.todayCount} activations recorded today. ` +
      `Personal baseline: ${personal.personalBaseline} ` +
      `activations per active day. ` +
      `Adaptive threshold: ${personal.adaptiveThreshold}. ` +
      `An unusual increase has been detected.`;

  }

  // CREATE ONE ALERT PER DEVICE
  result.push({
    ...base,

    id: `anomaly-${device.id}`,

    type: "anomaly_detection",

    title: anomalyTitle,

    description: anomalyDescription,

    severity: "warning",
  });
}

// ==========================================
// NIGHT PATTERN CHANGE DETECTION
// ==========================================

if (
  personal?.nightBaselineReady &&
  personal.nightPatternChanged
) {
  result.push({
    ...base,

    id: `night-change-${device.id}`,

    type: "night_pattern_change",

    title: "Night-time Pattern Change",

    description:
      `Night-time activity was recorded on ` +
      `${personal.recentNightDays} days ` +
      `in the last 7 days, compared with ` +
      `the patient's usual weekly median of ` +
      `${personal.usualNightDays} days.`,

    severity: "warning",
  });
}
      // ==========================================
      // 5. UNUSUAL DAILY ACTIVITY
      // ==========================================

      const dailySpike =
        analysis?.patternAlerts.some(
          (alert) =>
            alert.title ===
            "Higher Activity Today"
        );

      if (analysis && dailySpike) {

        result.push({

          ...base,

          id: `spike-${device.id}`,

          type: "daily_spike",

          title: "Unusual Daily Activity",

          description:
            `${analysis.todayCount} activations ` +
            `recorded today compared with ` +
            `a previous 7-day average of ` +
            `${analysis.previousDailyAverage.toFixed(2)}.`,

          severity: "warning",
        });
      }

      // ==========================================
      // 6. NIGHT-TIME USAGE
      // ==========================================

      if (analysis && analysis.nightUsage > 0) {

        const count = analysis.nightUsage;

        result.push({

          ...base,

          id: `night-${device.id}`,

          type: "night_usage",

          title: "Night-time Activity",

          description:
            `${count} activation${count === 1 ? "" : "s"} ` +
            `recorded between 10 PM and 6 AM ` +
            `during the last 7 days.`,

          severity: "information",
        });
      }

      // ==========================================
      // 7. DEVICE OFFLINE
      // ==========================================

      const lastSync = device.last_sync
        ? new Date(device.last_sync).getTime()
        : NaN;

      const age = currentTime - lastSync;

      const isOnline =
        Number.isFinite(lastSync) &&
        age >= -2000 &&
        age <= DEVICE_OFFLINE_AFTER;

      if (!isOnline) {

        result.push({

          ...base,

          id: `offline-${device.id}`,

          type: "offline",

          title: "Device Offline",

          description: device.last_sync
            ? `No recent heartbeat. Last sync: ` +
              `${formatDateTime(device.last_sync)}. ` +
              `The device may be sleeping.`
            : "No device heartbeat has been recorded.",

          severity: "information",
        });
      }
    }

    // ==========================================
    // SORT ALERTS BY PRIORITY
    // ==========================================

    const order: Record<Severity, number> = {
      priority: 0,
      warning: 1,
      information: 2,
    };

    return result.sort((a, b) => {

      const difference =
        order[a.severity] - order[b.severity];

      if (difference !== 0) {
        return difference;
      }

      return a.patientName.localeCompare(
        b.patientName
      );
    });

  }, [
    patients,
    devices,
    analysisByDevice,
    currentTime,
  ]);

  // ==========================================
  // SUMMARY STATISTICS
  // ==========================================

  const priorityCount = alerts.filter(
    (item) => item.severity === "priority"
  ).length;

  const warningCount = alerts.filter(
    (item) => item.severity === "warning"
  ).length;

  const affectedPatients = new Set(
    alerts.map((item) => item.patientId)
  ).size;

  // ==========================================
  // COUNT PATIENTS BY CATEGORY
  // ==========================================

  function countPatients(type: AlertType) {

    return new Set(
      alerts
        .filter((item) => item.type === type)
        .map((item) => item.patientId)
    ).size;
  }

  // ==========================================
  // SEARCH AND FILTER
  // ==========================================

  const filteredAlerts = useMemo(() => {

    const keyword =
      search.trim().toLowerCase();

    return alerts.filter((item) => {

      const matchesFilter =
        filter === "all" ||
        item.type === filter;

      const matchesSearch =
        item.patientName
          .toLowerCase()
          .includes(keyword) ||

        item.deviceCode
          .toLowerCase()
          .includes(keyword) ||

        item.title
          .toLowerCase()
          .includes(keyword);

      return matchesFilter && matchesSearch;

    });

  }, [alerts, search, filter]);

  // ==========================================
  // LOADING SCREEN
  // ==========================================

  if (loading) {

    return (

      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">

        <div className="text-center">

          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-700 border-t-cyan-400" />

          <p className="mt-4 text-sm text-slate-400">
            Loading smart alerts...
          </p>

        </div>

      </main>

    );
  }

  // ==========================================
  // DASHBOARD UI
  // ==========================================

  return (

    <main className="min-h-screen bg-slate-950 text-white">

      <DoctorNav />

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">

        {/* PAGE HEADER */}

        <section className="flex flex-col justify-between gap-5 md:flex-row md:items-center">

          <div>

            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-400">
              Patient Monitoring
            </p>

            <h1 className="mt-2 text-3xl font-bold md:text-4xl">
              Smart Alerts
            </h1>

            <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-400">
              Monitor device conditions and changes
              in recorded activity across your
              assigned patients.
            </p>

          </div>

          <div className="flex flex-wrap items-center gap-3">

            <span
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold ${
                realtimeConnected
                  ? "bg-emerald-500/10 text-emerald-400"
                  : "bg-slate-800 text-slate-400"
              }`}
            >

              <span
                className={`h-2 w-2 rounded-full ${
                  realtimeConnected
                    ? "animate-pulse bg-emerald-400"
                    : "bg-slate-500"
                }`}
              />

              {realtimeConnected
                ? "Realtime Connected"
                : "Periodic Updates"}

            </span>

            <button
              type="button"
              onClick={() =>
                setRefreshKey((value) => value + 1)
              }
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 transition hover:border-cyan-400 hover:text-cyan-400"
            >
              Refresh
            </button>

          </div>

        </section>

        {/* ERROR */}

        {message ? (

          <div
            role="alert"
            className="mt-8 rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300"
          >
            {message}
          </div>

        ) : (

          <>

            {/* SUMMARY CARDS */}

            <section className="mt-8 grid grid-cols-2 gap-4 xl:grid-cols-4">

              <SummaryCard
                title="Active Alerts"
                value={alerts.length}
                subtitle="All monitoring flags"
                color="text-cyan-400"
              />

              <SummaryCard
                title="Priority Review"
                value={priorityCount}
                subtitle="Higher review priority"
                color="text-red-400"
              />

              <SummaryCard
                title="Warnings"
                value={warningCount}
                subtitle="Changes to review"
                color="text-amber-400"
              />

              <SummaryCard
                title="Affected Patients"
                value={affectedPatients}
                subtitle={`Of ${patients.length} assigned patients`}
                color="text-violet-400"
              />

            </section>

            {/* ALERT CATEGORIES */}

            <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">

              <div className="flex flex-wrap items-center justify-between gap-3">

                <div>

                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
                    SIMS-CLOUD ANALYTICS
                  </p>

                  <h2 className="mt-2 text-xl font-bold">
                    Alert Overview
                  </h2>

                  <p className="mt-2 text-sm text-slate-400">
                    Number of patients in each category.
                  </p>

                </div>

                <button
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setSearch("");
                  }}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-400 hover:text-cyan-400"
                >
                  Reset Filters
                </button>

              </div>

              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3">

                {alertCategories.map((category) => (

                  <button
                    key={category.type}
                    type="button"
                    aria-pressed={
                      filter === category.type
                    }
                    onClick={() =>
                      setFilter(
                        filter === category.type
                          ? "all"
                          : category.type
                      )
                    }
                    className={`rounded-xl border p-4 text-left transition ${
                      filter === category.type
                        ? "border-cyan-400 bg-cyan-500/10"
                        : "border-slate-800 bg-slate-950/60 hover:border-slate-600"
                    }`}
                  >

                    <div className="flex items-center justify-between gap-2">

                      <span
                        aria-hidden="true"
                        className={`text-2xl font-bold ${category.color}`}
                      >
                        {category.icon}
                      </span>

                      <span
                        className={`text-2xl font-bold ${category.color}`}
                      >
                        {countPatients(category.type)}
                      </span>

                    </div>

                    <p className="mt-4 text-xs font-medium text-slate-300">
                      {category.title}
                    </p>

                  </button>

                ))}

              </div>

            </section>

            {/* MONITORING CENTRE */}

            <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">

              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">

                <div>

                  <p className="text-sm text-slate-400">
                    Monitoring Centre
                  </p>

                  <h2 className="mt-1 text-xl font-bold">
                    Active Patient Alerts
                  </h2>

                </div>

                {/* SEARCH AND FILTER */}

                <div className="flex flex-col gap-3 sm:flex-row">

                  <input
                    type="search"
                    aria-label="Search patients or devices"
                    placeholder="Search patient or device..."
                    value={search}
                    onChange={(event) =>
                      setSearch(event.target.value)
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-400 sm:w-64"
                  />

                  <select
                    aria-label="Filter alerts"
                    value={filter}
                    onChange={(event) =>
                      setFilter(
                        event.target.value as
                          | AlertType
                          | "all"
                      )
                    }
                    className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-300 outline-none focus:border-cyan-400"
                  >

                    <option value="all">
                      All Alerts
                    </option>

                    {alertCategories.map(
                      (category) => (

                        <option
                          key={category.type}
                          value={category.type}
                        >
                          {category.title}
                        </option>

                      )
                    )}

                  </select>

                </div>

              </div>

              {/* RESULTS COUNT */}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">

                <p className="text-xs text-slate-400">
                  Showing {filteredAlerts.length} of{" "}
                  {alerts.length} alerts
                </p>

                <p className="text-xs text-slate-400">
                  Last update:{" "}
                  {lastUpdated
                    ? formatDateTime(
                        new Date(lastUpdated).toISOString()
                      )
                    : "--"}
                </p>

              </div>

              {/* NO PATIENTS */}

              {patients.length === 0 ? (

                <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/50 p-10 text-center">

                  <h3 className="font-semibold">
                    No Assigned Patients
                  </h3>

                  <p className="mt-3 text-sm text-slate-400">
                    Alerts will appear when patient
                    assignments and monitoring data
                    are available.
                  </p>

                </div>

              ) : alerts.length === 0 ? (

                <div className="mt-6 rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-10 text-center">

                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-cyan-500/10 text-2xl text-cyan-400">
                    ✓
                  </div>

                  <h3 className="mt-4 text-lg font-semibold">
                    No Active Alerts
                  </h3>

                  <p className="mt-2 text-sm text-slate-400">
                    No available records currently
                    match the monitoring rules.
                  </p>

                </div>

              ) : filteredAlerts.length === 0 ? (

                <div className="mt-6 rounded-xl border border-slate-800 p-10 text-center">

                  <p className="font-medium">
                    No Matching Alerts
                  </p>

                  <p className="mt-2 text-sm text-slate-400">
                    Try another search or filter.
                  </p>

                </div>

              ) : (

                <div className="mt-6 space-y-4">

                  {filteredAlerts.map((alert) => (

                    <AlertCard
                      key={alert.id}
                      alert={alert}
                      onView={() =>
                        router.push(
                          `/doctor/patient/${alert.patientId}`
                        )
                      }
                    />

                  ))}

                </div>

              )}

            </section>

            {/* MONITORING CRITERIA */}

            <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
                Alert Rules
              </p>

              <h2 className="mt-2 text-xl font-bold">
                Monitoring Criteria
              </h2>

              <p className="mt-2 text-sm text-slate-400">
                Current prototype detection rules.
              </p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
<RuleCard
  title="Anomaly Detection"
  description="Combines personalised statistical analysis (Median and MAD) with machine learning (Isolation Forest) to detect unusual increases and changes in recorded activity patterns. An alert is generated when either or both methods detect an anomaly."
/>

<RuleCard
  title="Night Pattern Change"
  description="Night-time activity occurs on at least two more days than the usual weekly median calculated from the previous three weeks."
/>
                <RuleCard
                  title="High Usage"
                  description="Four or more activations recorded on the same device today."
                />

                <RuleCard
                  title="Low Battery"
                  description="Last recorded battery percentage below 20%."
                />

                <RuleCard
                  title="Low Remaining Doses"
                  description="20 or fewer estimated doses remaining."
                />

                <RuleCard
                  title="Weekly Increase"
                  description="At least 50% more activations than the previous seven days, with a non-zero baseline."
                />

                <RuleCard
                  title="Unusual Daily Activity"
                  description="Today's count is at least twice the previous seven-day average and exceeds every daily count in that period, with activity on at least three prior days."
                />

                <RuleCard
                  title="Night-time Activity"
                  description="At least one activation recorded between 10 PM and 6 AM during the last seven days."
                />

                <RuleCard
                  title="Device Offline"
                  description="No valid heartbeat within eight seconds. Power-saving mode can also produce this status."
                />

              </div>

            </section>

            {/* DISCLAIMER */}

            <section className="mt-6 rounded-2xl border border-amber-500/20 bg-amber-500/5 px-5 py-4">

              <p className="text-sm leading-6 text-amber-200">

                SIMS-Cloud uses experimental monitoring
                rules to identify changes in recorded
                device activity. Priority labels indicate
                review order only. Recorded activations
                do not confirm actual inhalation.
                Missing data may affect the results.
                These alerts do not provide a medical
                diagnosis or emergency assessment.

              </p>

            </section>

          </>

        )}

      </div>

    </main>
  );
}

// ==========================================
// SUMMARY CARD
// ==========================================

function SummaryCard({
  title,
  value,
  subtitle,
  color,
}: {
  title: string;
  value: number;
  subtitle: string;
  color: string;
}) {

  return (

    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">

      <p className="text-sm text-slate-400">
        {title}
      </p>

      <p className={`mt-3 text-3xl font-bold ${color}`}>
        {value}
      </p>

      <p className="mt-2 text-xs leading-5 text-slate-400">
        {subtitle}
      </p>

    </div>

  );
}

// ==========================================
// INDIVIDUAL ALERT CARD
// ==========================================

function AlertCard({
  alert,
  onView,
}: {
  alert: AlertItem;
  onView: () => void;
}) {

  const category = alertCategories.find(
    (item) => item.type === alert.type
  );

  const cardStyle =
    alert.type === "night_usage"
      ? "border-violet-500/25 bg-violet-500/5"
      : alert.type === "offline"
      ? "border-slate-700 bg-slate-950/60"
      : alert.type === "low_battery" ||
        alert.type === "high_usage"
      ? "border-red-500/25 bg-red-500/5"
      : "border-amber-500/25 bg-amber-500/5";

  const badgeStyle =
    alert.severity === "priority"
      ? "bg-red-500/10 text-red-400"
      : alert.severity === "warning"
      ? "bg-amber-500/10 text-amber-400"
      : alert.type === "night_usage"
      ? "bg-violet-500/10 text-violet-400"
      : "bg-slate-800 text-slate-300";

  const badgeText =
    alert.severity === "priority"
      ? "Priority Review"
      : alert.severity === "warning"
      ? "Warning"
      : "Information";

  return (

    <div className={`rounded-2xl border p-5 ${cardStyle}`}>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">

        <div className="flex gap-4">

          <div
            aria-hidden="true"
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-950/60 text-2xl font-bold ${
              category?.color || "text-cyan-400"
            }`}
          >
            {category?.icon || "!"}
          </div>

          <div>

            <div className="flex flex-wrap items-center gap-3">

              <h3 className="font-semibold text-white">
                {alert.title}
              </h3>

              <span
                className={`rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-wide ${badgeStyle}`}
              >
                {badgeText}
              </span>

            </div>

            <button
              type="button"
              onClick={onView}
              className="mt-3 text-left text-sm font-semibold text-cyan-400 transition hover:text-cyan-300 hover:underline"
            >
              {alert.patientName}
            </button>

            <p className="mt-1 text-xs text-slate-400">
              Device: {alert.deviceCode}
            </p>

            <p className="mt-3 text-sm leading-6 text-slate-300">
              {alert.description}
            </p>

          </div>

        </div>

        <button
          type="button"
          onClick={onView}
          className="shrink-0 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300"
        >
          View Patient →
        </button>

      </div>

    </div>

  );
}

// ==========================================
// MONITORING RULE CARD
// ==========================================

function RuleCard({
  title,
  description,
}: {
  title: string;
  description: string;
}) {

  return (

    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

      <h3 className="text-sm font-semibold text-white">
        {title}
      </h3>

      <p className="mt-2 text-sm leading-6 text-slate-400">
        {description}
      </p>

    </div>

  );
}

// ==========================================
// MALAYSIA DATE AND TIME
// ==========================================

function formatDateTime(
  dateString: string | null
) {

  if (
    !dateString ||
    Number.isNaN(Date.parse(dateString))
  ) {
    return "Unknown";
  }

  return new Date(dateString).toLocaleString(
    "en-MY",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Kuala_Lumpur",
    }
  );
}