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
  | "unusual_usage"
  | "high_usage"
  | "low_dose"
  | "low_battery"
  | "offline"
  | "weekly_increase"
  | "daily_spike";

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

const DAY = 86400000;

const OFFSET = 8 * 60 * 60 * 1000;

const DEVICE_OFFLINE_AFTER = 8000;

// ==========================================
// ALERT CATEGORIES
// ==========================================

const alertCategories: {
  type: AlertType;
  title: string;
  icon: string;
  color: string;
}[] = [

  {
    type: "unusual_usage",
    title: "Unusual Usage",
    icon: "✦",
    color: "text-violet-400",
  },

  {
    type: "high_usage",
    title: "Frequent Use Today",
    icon: "!",
    color: "text-red-400",
  },

  {
    type: "daily_spike",
    title: "More Presses Than Usual",
    icon: "↑",
    color: "text-amber-400",
  },

  {
    type: "weekly_increase",
    title: "More Presses This Week",
    icon: "↗",
    color: "text-orange-400",
  },

  {
    type: "low_dose",
    title: "Low Doses",
    icon: "↓",
    color: "text-amber-400",
  },

  {
    type: "low_battery",
    title: "Low Battery",
    icon: "▣",
    color: "text-red-400",
  },

  {
    type: "offline",
    title: "Device Offline",
    icon: "×",
    color: "text-slate-400",
  },

];

// ==========================================
// LOAD 30 DAYS OF ACTIVITY
// ==========================================

async function loadActivityRecords(
  patientIds: string[],
  now: number
): Promise<Usage[]> {

  if (patientIds.length === 0) {
    return [];
  }

  const startTime =
    Math.floor((now + OFFSET) / DAY) * DAY
    - OFFSET
    - 29 * DAY;

  const records: Usage[] = [];

  for (
    let i = 0;
    i < patientIds.length;
    i += 40
  ) {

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

  const [analysisTime, setAnalysisTime] =
    useState(Date.now());

  const [search, setSearch] =
    useState("");

  const [filter, setFilter] =
    useState<AlertType | "all">("all");

  const [refreshKey, setRefreshKey] =
    useState(0);

  const [
    realtimeConnected,
    setRealtimeConnected,
  ] = useState(false);

  const [lastUpdated, setLastUpdated] =
    useState<number | null>(null);

  // ==========================================
  // CLOCK
  // ==========================================

  useEffect(() => {

    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => clearInterval(timer);

  }, []);

  const analysisDay = Math.floor(
    (currentTime + OFFSET) / DAY
  );

  // ==========================================
  // LOAD PATIENTS AND REALTIME DATA
  // ==========================================

  useEffect(() => {

    let active = true;
    let busy = false;
    let queued = false;

    let doctorId = "";

    let patientIds: string[] = [];

    let channel:
      ReturnType<typeof supabase.channel>
      | null = null;

    let refreshTimer:
      ReturnType<typeof setTimeout>
      | undefined;

    // ========================================
    // LOAD DASHBOARD
    // ========================================

    async function loadDashboard() {

      if (!active || !doctorId) return;

      if (busy) {
        queued = true;
        return;
      }

      busy = true;

      try {

        // GET ASSIGNED PATIENTS

        const assignmentIds =
          new Set<string>();

        let assignmentOffset = 0;

        while (true) {

          const { data, error } =
            await supabase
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

          if (error) throw error;

          if (!data?.length) break;

          data.forEach((item) => {
            assignmentIds.add(item.patient_id);
          });

          assignmentOffset += data.length;

          if (!active) return;
        }

        const ids =
          Array.from(assignmentIds);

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

        const patientRecords: Patient[] = [];

        const deviceRecords: Device[] = [];

        // GET PATIENT PROFILES AND DEVICES

        for (
          let i = 0;
          i < ids.length;
          i += 40
        ) {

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

          patientRecords.push(
            ...(patientData || [])
          );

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
              .order("id", {
                ascending: true,
              })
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

        const visibleIds =
          patientRecords.map((patient) => patient.id);

        const now = Date.now();

        const usageRecords =
          await loadActivityRecords(
            visibleIds,
            now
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

        setAnalysisTime(now);

        setLastUpdated(Date.now());

        setMessage("");

      } catch (error) {

        console.error("Alerts error:", error);

        if (active) {

          patientIds = [];

          setMessage(
            "Unable to load patient alerts. Please refresh."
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

    // ========================================
    // REFRESH CONTROL
    // ========================================

    function scheduleRefresh() {

      if (!active || refreshTimer) return;

      refreshTimer = setTimeout(() => {

        refreshTimer = undefined;

        void loadDashboard();

      }, 500);

    }

    // ========================================
    // VERIFY DOCTOR
    // ========================================

    async function setupAlerts() {

      try {

        setLoading(true);
        setMessage("");
        setRealtimeConnected(false);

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
            "Unable to verify your account."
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

        // ====================================
        // SUPABASE REALTIME
        // ====================================

        channel = supabase
          .channel(`doctor-alerts-${doctorId}`)

          // NEW INHALER PRESS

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

              setAnalysisTime(Date.now());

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
            () => {
              scheduleRefresh();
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

              if (busy) queued = true;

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

          // PATIENT ASSIGNMENT CHANGES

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
            "Unable to start patient alerts."
          );

          setLoading(false);
        }

      }
    }

    void setupAlerts();

    // AUTOMATIC REFRESH EVERY MINUTE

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

    // ACCOUNT CHANGES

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

    // CLEANUP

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
  // GROUP RECORDS BY DEVICE
  // ==========================================

  const usageByDevice = useMemo(() => {

    const grouped = new Map<string, Usage[]>();

    for (const item of usage) {

      const key =
        JSON.stringify([
          item.patient_id,
          item.device_id,
        ]);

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
  // AI ANALYSIS
  // ==========================================

  const analysisByDevice = useMemo(() => {

    const analyses = new Map<
      string,
      ReturnType<typeof analyzeInhalerUsage>
    >();

    usageByDevice.forEach((records, key) => {

      analyses.set(
        key,
        analyzeInhalerUsage(
          records,
          analysisTime
        )
      );

    });

    return analyses;

  }, [usageByDevice, analysisTime]);

  // ==========================================
  // GENERATE ALERTS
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

      const base = {
        patientId: patient.id,
        patientName:
          patient.full_name || "Unknown Patient",
        deviceCode: device.device_code,
      };

      const key = JSON.stringify([
        patient.id,
        device.id,
      ]);

      const analysis =
        analysisByDevice.get(key);

      // ======================================
      // 1. FREQUENT USE TODAY
      // ======================================

      if (analysis && analysis.todayCount >= 4) {

        result.push({

          ...base,

          id: `high-${device.id}`,

          type: "high_usage",

          title: "Frequent Use Today",

          description:
            `${analysis.todayCount} inhaler presses ` +
            `were recorded today. This prototype ` +
            `flags 4 or more presses for review.`,

          severity: "priority",

        });

      }

      // ======================================
      // 2. LOW BATTERY
      // ======================================

      const battery =
        device.battery_percentage;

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
            `The last battery reading was ` +
            `${battery}%. Updated on ` +
            `${formatDateTime(
              device.battery_updated_at
            )}.`,

          severity:
            battery <= 10
              ? "priority"
              : "warning",

        });

      }

      // ======================================
      // 3. LOW DOSES
      // ======================================

      if (
        Number.isFinite(device.remaining_doses) &&
        device.remaining_doses <= 20
      ) {

        result.push({

          ...base,

          id: `dose-${device.id}`,

          type: "low_dose",

          title: "Low Doses",

          description:
            `An estimated ${device.remaining_doses} ` +
            `of ${device.total_doses} doses remain.`,

          severity:
            device.remaining_doses <= 10
              ? "priority"
              : "warning",

        });

      }

      // ======================================
      // 4. WEEKLY INCREASE
      // ======================================

      if (
        analysis &&
        analysis.previous7Days > 0 &&
        analysis.last7Days >=
          analysis.previous7Days * 1.5
      ) {

        const difference =
          analysis.last7Days -
          analysis.previous7Days;

        result.push({

          ...base,

          id: `weekly-${device.id}`,

          type: "weekly_increase",

          title: "More Presses This Week",

          description:
            `${analysis.last7Days} presses were ` +
            `recorded in the last 7 days, compared ` +
            `with ${analysis.previous7Days} in the ` +
            `previous 7 days. That is ${difference} ` +
            `more ${difference === 1
              ? "press"
              : "presses"}.`,

          severity: "warning",

        });

      }

      // ======================================
      // 5. AI AND PERSONAL USAGE CHECK
      // ======================================

      if (analysis) {

        const personal =
          analysis.personalAnalysis;

        const ai =
          analysis.mlAnalysis;

        const higherThanUsual =
          personal.baselineReady &&
          personal.anomalyDetected;

        const unusualPattern =
          ai.score !== null &&
          ai.status === "Unusual pattern";

        if (
          higherThanUsual ||
          unusualPattern
        ) {

          let description = "";

          if (
            higherThanUsual &&
            unusualPattern
          ) {

            description =
              `${analysis.todayCount} presses were ` +
              `recorded today. The usual count is ` +
              `${personal.personalBaseline} on days ` +
              `with recorded use. AI also found an ` +
              `unusual pattern in the records.`;

          } else if (unusualPattern) {

            description =
              `AI found a change in the number ` +
              `of presses or how close together ` +
              `they were. Check the patient's ` +
              `usage history.`;

          } else {

            description =
              `${analysis.todayCount} presses were ` +
              `recorded today, compared with a usual ` +
              `count of ${personal.personalBaseline} ` +
              `on days with recorded use.`;

          }

          result.push({

            ...base,

            id: `unusual-${device.id}`,

            type: "unusual_usage",

            title: "Unusual Usage",

            description,

            severity: "warning",

          });

        }

        // ====================================
        // 6. MORE PRESSES THAN USUAL
        // ====================================

        const previousDays =
          analysis.dailyCounts.slice(1, 8);

        const daysWithUsage =
          previousDays.filter(
            (count) => count > 0
          ).length;

        const dailyAverage =
          previousDays.reduce(
            (sum, count) => sum + count,
            0
          ) / 7;

        const dailySpike =
          daysWithUsage >= 3 &&
          analysis.todayCount >=
            dailyAverage * 2 &&
          analysis.todayCount >
            Math.max(...previousDays);

        if (dailySpike) {

          result.push({

            ...base,

            id: `daily-${device.id}`,

            type: "daily_spike",

            title: "More Presses Than Usual",

            description:
              `${analysis.todayCount} presses were ` +
              `recorded today. The average during ` +
              `the previous 7 days was ` +
              `${dailyAverage.toFixed(1)} presses ` +
              `per day.`,

            severity: "warning",

          });

        }

      }

      // ======================================
      // 7. DEVICE OFFLINE
      // ======================================

      const lastSync = device.last_sync
        ? Date.parse(device.last_sync)
        : NaN;

      const age =
        currentTime - lastSync;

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

          description:
            device.last_sync
              ? `Last connected on ` +
                `${formatDateTime(device.last_sync)}. ` +
                `The device may be in power-saving mode.`
              : "No connection has been recorded yet.",

          severity: "information",

        });

      }

    }

    // ========================================
    // SORT ALERTS
    // ========================================

    const order: Record<Severity, number> = {
      priority: 0,
      warning: 1,
      information: 2,
    };

    return result.sort((a, b) => {

      const difference =
        order[a.severity] -
        order[b.severity];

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
  // SUMMARY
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
  // LOADING
  // ==========================================

  if (loading) {

    return (

      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">

        <div className="text-center">

          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-700 border-t-cyan-400" />

          <p className="mt-4 text-sm text-slate-400">
            Loading patient alerts...
          </p>

        </div>

      </main>

    );

  }

  // ==========================================
  // WEBSITE DESIGN
  // ==========================================

  return (

    <main className="min-h-screen bg-slate-950 text-white">

      <DoctorNav />

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">

        {/* PAGE HEADER */}

        <section className="flex flex-wrap items-center justify-between gap-5">

          <div>

            <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
              Patient Monitoring
            </p>

            <h1 className="mt-2 text-3xl font-bold md:text-4xl">
              Patient Alerts
            </h1>

            <p className="mt-2 text-sm text-slate-400">
              Check changes in inhaler use and
              device status.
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
                ? "Live Updates"
                : "Automatic Refresh"}

            </span>

            <button
              type="button"
              onClick={() =>
                setRefreshKey((v) => v + 1)
              }
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 transition hover:border-cyan-400"
            >
              Refresh
            </button>

          </div>

        </section>

        {message ? (

          <div
            role="alert"
            className="mt-8 rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-red-300"
          >
            {message}
          </div>

        ) : (

          <>

            {/* SUMMARY CARDS */}

            <section className="mt-8 grid grid-cols-2 gap-4 xl:grid-cols-4">

              <SummaryCard
                title="Total Alerts"
                value={alerts.length}
                subtitle="All current alerts"
                color="text-cyan-400"
              />

              <SummaryCard
                title="Check First"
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
                title="Patients with Alerts"
                value={affectedPatients}
                subtitle={`Out of ${patients.length} patients`}
                color="text-violet-400"
              />

            </section>

            {/* ALERT TYPES */}

            <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">

              <div className="flex flex-wrap items-center justify-between gap-4">

                <div>

                  <h2 className="text-xl font-bold">
                    Alert Types
                  </h2>

                  <p className="mt-2 text-sm text-slate-400">
                    Select a category to see the
                    patients with that alert.
                  </p>

                </div>

                <button
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setSearch("");
                  }}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-cyan-400 hover:border-cyan-400"
                >
                  Show All
                </button>

              </div>

              <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">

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
                        : "border-slate-800 bg-slate-950/60 hover:border-cyan-500/50"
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
                        className={`text-3xl font-bold ${category.color}`}
                      >
                        {countPatients(category.type)}
                      </span>

                    </div>

                    <p className="mt-4 text-sm font-medium text-white">
                      {category.title}
                    </p>

                    <p className="mt-1 text-xs text-slate-400">
                      Patients
                    </p>

                  </button>

                ))}

                {/* ALL PATIENTS WITH ALERTS */}

                <button
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setSearch("");
                  }}
                  className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4 text-left transition hover:border-cyan-400"
                >

                  <div className="flex items-center justify-between">

                    <span className="text-2xl text-cyan-400">
                      ≡
                    </span>

                    <span className="text-3xl font-bold text-cyan-400">
                      {affectedPatients}
                    </span>

                  </div>

                  <p className="mt-4 text-sm font-medium">
                    All Alert Types
                  </p>

                  <p className="mt-1 text-xs text-slate-400">
                    Patients
                  </p>

                </button>

              </div>

            </section>

            {/* PATIENT ALERT LIST */}

            <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">

              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">

                <div>

                  <h2 className="text-xl font-bold">
                    Current Alerts
                  </h2>

                  <p className="mt-2 text-sm text-slate-400">
                    Patients and devices to review.
                  </p>

                </div>

                {/* SEARCH AND FILTER */}

                <div className="flex flex-col gap-3 sm:flex-row">

                  <input
                    type="search"
                    aria-label="Search patient or device"
                    placeholder="Search patient or device..."
                    value={search}
                    onChange={(event) =>
                      setSearch(event.target.value)
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-cyan-400 sm:w-64"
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

              {/* RESULTS */}

              <div className="mt-5 flex flex-wrap justify-between gap-3">

                <p className="text-xs text-slate-400">
                  Showing {filteredAlerts.length} of{" "}
                  {alerts.length} alerts
                </p>

                <p className="text-xs text-slate-400">
                  Last updated{" "}
                  {lastUpdated
                    ? formatDateTime(
                        new Date(lastUpdated).toISOString()
                      )
                    : "--"}
                </p>

              </div>

              {/* NO PATIENTS */}

              {patients.length === 0 ? (

                <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/50 p-10 text-center">

                  <h3 className="font-semibold text-white">
                    No Patients Assigned
                  </h3>

                  <p className="mt-2 text-sm text-slate-400">
                    Alerts will appear when patients
                    are assigned to your account.
                  </p>

                </div>

              ) : alerts.length === 0 ? (

                <div className="mt-6 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-10 text-center">

                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-cyan-500/10 text-2xl text-cyan-400">
                    ✓
                  </div>

                  <h3 className="mt-4 text-lg font-semibold">
                    No Current Alerts
                  </h3>

                  <p className="mt-2 text-sm text-slate-400">
                    No available records have
                    triggered an alert.
                  </p>

                </div>

              ) : filteredAlerts.length === 0 ? (

                <div className="mt-6 rounded-xl border border-slate-800 p-10 text-center">

                  <p className="font-semibold">
                    No Matching Alerts
                  </p>

                  <p className="mt-2 text-sm text-slate-400">
                    Try another search or category.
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

            {/* HOW ALERTS WORK */}

            <details className="mt-8 rounded-2xl border border-slate-800 bg-slate-900">

              <summary className="cursor-pointer p-6 text-lg font-semibold text-cyan-400">
                How Alerts Work
              </summary>

              <div className="px-6 pb-6">

                <p className="mb-5 text-sm text-slate-400">
                  These are the current rules used
                  by the SIMS-Cloud prototype.
                </p>

                <div className="grid gap-4 sm:grid-cols-2">

                  <RuleCard
                    title="Unusual Usage"
                    description="The system compares recorded presses with the patient's usual activity. It checks for an unusual increase or a change in how close together the presses are."
                  />

                  <RuleCard
                    title="Frequent Use Today"
                    description="Four or more inhaler presses are recorded on the same device today."
                  />

                  <RuleCard
                    title="More Presses Than Usual"
                    description="Today's count is at least double the previous 7-day average and higher than every day in that period. At least 3 previous days must have recorded presses."
                  />

                  <RuleCard
                    title="More Presses This Week"
                    description="The last 7 days have at least 50% more presses than the previous 7 days, which must have at least one recorded press."
                  />

                  <RuleCard
                    title="Low Doses"
                    description="The estimated number of doses left is 20 or fewer."
                  />

                  <RuleCard
                    title="Low Battery"
                    description="The last recorded battery level is below 20%."
                  />

                  <RuleCard
                    title="Device Offline"
                    description="The device has not sent a valid update within 8 seconds. It may also be in power-saving mode."
                  />

                </div>

              </div>

            </details>

            {/* DISCLAIMER */}

            <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-5">

              <p className="text-xs leading-6 text-slate-400">
                SIMS-Cloud uses experimental rules to
                highlight changes in recorded activity.
                Alert priority only determines review
                order. Recorded presses do not confirm
                inhalation. Missing data may affect
                results. These alerts do not provide
                medical diagnoses, prescribed dose
                limits or emergency assessments.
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

      <p
        className={`mt-3 text-3xl font-bold ${color}`}
      >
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
    alert.severity === "priority"
      ? "border-red-500/30 bg-red-500/5"
      : alert.severity === "warning"
      ? "border-amber-500/25 bg-amber-500/5"
      : "border-slate-700 bg-slate-950/60";

  const badgeStyle =
    alert.severity === "priority"
      ? "bg-red-500/10 text-red-400"
      : alert.severity === "warning"
      ? "bg-amber-500/10 text-amber-400"
      : "bg-slate-800 text-slate-300";

  const badgeText =
    alert.severity === "priority"
      ? "Check First"
      : alert.severity === "warning"
      ? "Warning"
      : "Information";

  return (

    <div
      className={`rounded-2xl border p-5 ${cardStyle}`}
    >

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
                className={`rounded-full px-3 py-1 text-xs font-semibold ${badgeStyle}`}
              >
                {badgeText}
              </span>

            </div>

            <button
              type="button"
              onClick={onView}
              className="mt-3 text-left text-sm font-semibold text-cyan-400 hover:underline"
            >
              {alert.patientName}
            </button>

            <p className="mt-1 text-xs text-slate-400">
              Device ID · {alert.deviceCode}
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
// RULE CARD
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

      <h3 className="font-semibold text-white">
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