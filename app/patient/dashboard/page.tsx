"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import PatientNav from "@/app/components/PatientNav";
import {
  analyzeInhalerUsage
} from "@/lib/inhalerAnalysis";

type Profile = {
  id: string;
  full_name: string | null;
  role: string | null;
};

type Device = {
  id: string;
  device_code: string;
  device_name: string | null;
  total_doses: number;
  remaining_doses: number;
  status: string;
  last_sync: string | null;
  battery_percentage: number | null;
  battery_updated_at: string | null;
};

type Usage = {
  id: number;
  activation_detected: boolean;
  remaining_doses: number | null;
  used_at: string;
};

export default function PatientDashboard() {
  // ==========================================
// LOAD 30 DAYS FOR SMART ANALYSIS
// ==========================================

async function loadAnalysisData(
  patientId: string,
  deviceId: string
): Promise<Usage[]> {

  const now = Date.now();
  const offset = 8 * 60 * 60 * 1000;
  const day = 86400000;

  const startTime =
    Math.floor((now + offset) / day) * day
    - offset
    - 29 * day;

  const records: Usage[] = [];
  const pageSize = 500;

  let lastId: number | null = null;

  while (true) {

    let query = supabase
      .from("inhaler_usage")
      .select(
        "id, activation_detected, remaining_doses, used_at"
      )
      .eq("patient_id", patientId)
      .eq("device_id", deviceId)
      .eq("activation_detected", true)
      .gte("used_at", new Date(startTime).toISOString())
      .lte("used_at", new Date(now).toISOString())
      .order("id", { ascending: true })
      .limit(pageSize);

    if (lastId !== null) {
      query = query.gt("id", lastId);
    }

    const { data, error } = await query;

    if (error) {
      console.error("Analysis data error:", error);
      throw error;
    }

    if (!data || data.length === 0) {
      break;
    }

    records.push(...data);

    lastId = data[data.length - 1].id;
  }

  return records;
}
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [device, setDevice] = useState<Device | null>(null);
  const [usage, setUsage] = useState<Usage[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [currentTime, setCurrentTime] = useState(Date.now());
  // ==========================================
// SMART ANALYSIS STATE
// ==========================================

const [analysisData, setAnalysisData] =
  useState<Usage[]>([]);

const [analysisLoading, setAnalysisLoading] =
  useState(true);

const [analysisError, setAnalysisError] =
  useState(false);

const analysisDay = Math.floor(
  (currentTime + 8 * 60 * 60 * 1000) / 86400000
);

// ==========================================
// AUTOMATIC SMART ANALYSIS
// ==========================================

useEffect(() => {
  const patientId = profile?.id;
  const deviceId = device?.id;

  if (!patientId || !deviceId) return;

  let active = true;

  async function refreshAnalysis(
    patient: string,
    inhaler: string
  ) {
    try {
      setAnalysisLoading(true);
      setAnalysisError(false);

      const data = await loadAnalysisData(
        patient,
        inhaler
      );

      if (active) {
        setAnalysisData(data);
      }

    } catch (error) {
      console.error("Smart Analysis error:", error);

      if (active) {
        setAnalysisError(true);
        setAnalysisData([]);
      }

    } finally {
      if (active) {
        setAnalysisLoading(false);
      }
    }
  }

  refreshAnalysis(patientId, deviceId);

  return () => {
    active = false;
  };

}, [profile?.id, device?.id, usage, analysisDay]);

// CALCULATE SMART INSIGHTS

// ==========================================
// SIMULATION MODE
// ==========================================

// ==========================================
// AI SIMULATION CONTROL
// ==========================================

const [simulationType, setSimulationType] =
  useState<"REAL" | "NORMAL" | "ANOMALY">("REAL");

const SIMULATION_MODE =
  process.env.NODE_ENV === "development" &&
  simulationType !== "REAL";

// ==========================================
// SMART ANALYSIS + ML SIMULATION
// ==========================================

const smartAnalysis = useMemo(() => {

  // REAL SUPABASE DATA
  if (!SIMULATION_MODE) {
    return analyzeInhalerUsage(analysisData);
  }

  // FIXED SIMULATION TIME
  const simulationNow = Date.parse(
    "2026-12-19T23:59:00+08:00"
  );

  const simulatedData: {
    id: number;
    used_at: string;
    activation_detected: boolean;
  }[] = [];

  // ADD SIMULATED ACTIVATION
  function addUsage(
    daysAgo: number,
    minutes: number
  ) {

    simulatedData.push({
      id: simulatedData.length + 1,

      used_at: new Date(
        simulationNow -
        daysAgo * 86400000 -
        (1439 - minutes) * 60000
      ).toISOString(),

      activation_detected: true,
    });
  }

  // ==========================================
  // TODAY'S SIMULATED ACTIVITY
  // ==========================================

  const todayTimes =
    simulationType === "ANOMALY"
      ? [480, 485, 490]
      : [480, 840, 1200];

  todayTimes.forEach((time) => {
    addUsage(0, time);
  });

  // ==========================================
  // 28 DAYS OF TRAINING HISTORY
  // ==========================================

  for (let d = 1; d <= 28; d++) {

    const times =
      d === 1
        ? [480, 490, 1200]
        : d % 4 === 0
        ? [480, 840]
        : d % 5 === 0
        ? [480, 840, 1200, 1220]
        : [480, 840, 1200];

    times.forEach((time) => {
      addUsage(d, time);
    });
  }

  // ==========================================
  // RUN STATISTICAL AND ML ANALYSIS
  // ==========================================

  return analyzeInhalerUsage(
    simulatedData,
    simulationNow
  );

}, [analysisData, SIMULATION_MODE, simulationType]);
  // ==================================================
  // INITIAL LOAD + SUPABASE REALTIME
  // ==================================================
  useEffect(() => {
    let active = true;
    let usageChannel: ReturnType<typeof supabase.channel> | null = null;
    let deviceChannel: ReturnType<typeof supabase.channel> | null = null;

    async function setupDashboard() {
      const user = await loadDashboard();

      if (!user || !active) {
        return;
      }

      console.log("Starting SIMS-Cloud Realtime...");

      // ==========================================
      // REALTIME - NEW INHALER USAGE
      // ==========================================
      usageChannel = supabase
        .channel(`patient-usage-${user.id}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "inhaler_usage",
            filter: `patient_id=eq.${user.id}`,
          },
          (payload) => {
            console.log("New inhaler usage:", payload);

            const newUsage = payload.new as Usage;

            setUsage((currentUsage) => {
              const alreadyExists = currentUsage.some(
                (item) => item.id === newUsage.id
              );

              if (alreadyExists) {
                return currentUsage;
              }

              return [newUsage, ...currentUsage].slice(0, 100);
            });
          }
        )
        .subscribe((status) => {
          console.log("Usage Realtime:", status);
        });

      // ==========================================
      // REALTIME - DEVICE UPDATE
      // ==========================================
      deviceChannel = supabase
        .channel(`patient-device-${user.id}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "devices",
            filter: `patient_id=eq.${user.id}`,
          },
          (payload) => {
            console.log("Device updated:", payload);

            const updatedDevice = payload.new as Device;

            setDevice(updatedDevice);
          }
        )
        .subscribe((status) => {
          console.log("Device Realtime:", status);
        });
    }

    setupDashboard();

    // ==========================================
    // CLEANUP REALTIME
    // ==========================================
    return () => {
      active = false;

      if (usageChannel) {
        supabase.removeChannel(usageChannel);
      }

      if (deviceChannel) {
        supabase.removeChannel(deviceChannel);
      }
    };
  }, [router]);

  // ==================================================
  // DEVICE ONLINE / OFFLINE TIMER
  // ==================================================
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, []);

  // ==================================================
  // LOAD DASHBOARD
  // ==================================================
  async function loadDashboard() {
    try {
      setLoading(true);
      setMessage("");

      // ==========================================
      // CHECK LOGIN
      // ==========================================
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return null;
      }

      // ==========================================
      // GET PATIENT PROFILE
      // ==========================================
      const { data: profileData, error: profileError } =
        await supabase
          .from("profiles")
          .select("id, full_name, role")
          .eq("id", user.id)
          .single();

      if (profileError || !profileData) {
        console.error("Profile error:", profileError);
        setMessage("Unable to load patient profile.");
        return null;
      }

      // ==========================================
      // CHECK ROLE
      // ==========================================
      if (profileData.role === "doctor") {
        router.push("/doctor/dashboard");
        return null;
      }

      if (profileData.role !== "patient") {
        router.push("/login");
        return null;
      }

      setProfile(profileData);

      // ==========================================
      // GET PATIENT DEVICE
      // ==========================================
      const { data: deviceData, error: deviceError } =
        await supabase
          .from("devices")
          .select(
  "id, device_code, device_name, total_doses, remaining_doses, status, last_sync, battery_percentage, battery_updated_at"
)
          .eq("patient_id", user.id)
          .limit(1)
          .maybeSingle();

      if (deviceError) {
        console.error("Device error:", deviceError);
        setMessage("Unable to load smart inhaler device.");
        return null;
      }

      setDevice(deviceData || null);

      // ==========================================
      // GET USAGE HISTORY
      // ==========================================
      const { data: usageData, error: usageError } =
        await supabase
          .from("inhaler_usage")
          .select(
            "id, activation_detected, remaining_doses, used_at"
          )
          .eq("patient_id", user.id)
          .order("used_at", { ascending: false })
          .limit(100);

      if (usageError) {
        console.error("Usage error:", usageError);
        setMessage("Unable to load inhaler usage.");
        return null;
      }

      setUsage(usageData || []);

      return user;
    } catch (error) {
      console.error("Dashboard error:", error);

      setMessage(
        "Something went wrong while loading the dashboard."
      );

      return null;
    } finally {
      setLoading(false);
    }
  }

  // ==========================================
  // TODAY USAGE
  // ==========================================
  const todayUsage = useMemo(() => {
    const today = new Date();

    return usage.filter((item) => {
      if (!item.activation_detected) return false;

      const date = new Date(item.used_at);

      return (
        date.getFullYear() === today.getFullYear() &&
        date.getMonth() === today.getMonth() &&
        date.getDate() === today.getDate()
      );
    }).length;
  }, [usage]);

  // ==========================================
  // LAST USAGE
  // ==========================================
  const lastUsage = useMemo(() => {
    return usage.find(
      (item) => item.activation_detected
    );
  }, [usage]);

  // ==========================================
  // TOTAL RECORDED USAGE
  // ==========================================
  const totalUsage = useMemo(() => {
    return usage.filter(
      (item) => item.activation_detected
    ).length;
  }, [usage]);

  // ==========================================
  // LAST 7 DAYS
  // ==========================================
  const weeklyData = useMemo(() => {
    const result: {
      day: string;
      date: string;
      count: number;
    }[] = [];

    for (let i = 6; i >= 0; i--) {
      const start = new Date();

      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - i);

      const end = new Date(start);
      end.setDate(end.getDate() + 1);

      const count = usage.filter((item) => {
        if (!item.activation_detected) {
          return false;
        }

        const date = new Date(item.used_at);

        return date >= start && date < end;
      }).length;

      result.push({
        day: start.toLocaleDateString("en-MY", {
          weekday: "short",
        }),

        date: start.toLocaleDateString("en-MY", {
          day: "2-digit",
          month: "short",
        }),

        count,
      });
    }

    return result;
  }, [usage]);

  const maxUsage = Math.max(
    ...weeklyData.map((item) => item.count),
    1
  );

  // ==========================================
  // DOSE LEVEL
  // ==========================================
  const dosePercentage = device
    ? Math.max(
        0,
        Math.min(
          100,
          device.total_doses > 0
            ? (device.remaining_doses /
                device.total_doses) *
              100
            : 0
        )
      )
    : 0;

  const lowDose: boolean =
    device !== null &&
    device.remaining_doses <= 20;

  // ==========================================
  // DEVICE CONNECTION STATUS
  // ==========================================
  const DEVICE_OFFLINE_AFTER = 8 * 1000;
  // ==========================================
// BATTERY MONITORING
// ==========================================

const batteryPercentage =
  device?.battery_percentage ?? null;

const batteryAvailable =
  batteryPercentage !== null;

const lowBattery =
  batteryPercentage !== null &&
  batteryPercentage < 20;

const batteryColor =
  batteryPercentage === null
    ? "bg-slate-500"
    : batteryPercentage < 20
    ? "bg-red-500"
    : batteryPercentage <= 50
    ? "bg-yellow-400"
    : "bg-emerald-400";

const batteryTextColor =
  batteryPercentage === null
    ? "text-slate-400"
    : batteryPercentage < 20
    ? "text-red-400"
    : batteryPercentage <= 50
    ? "text-yellow-400"
    : "text-emerald-400";

const batteryStatus =
  batteryPercentage === null
    ? "Not Available"
    : batteryPercentage < 20
    ? "Low Battery"
    : batteryPercentage <= 50
    ? "Medium"
    : "Good";

  const isDeviceOnline = useMemo(() => {
    if (!device?.last_sync) {
      return false;
    }

    const lastSyncTime = new Date(
      device.last_sync
    ).getTime();

    if (Number.isNaN(lastSyncTime)) {
      return false;
    }

    return (
      currentTime - lastSyncTime <=
      DEVICE_OFFLINE_AFTER
    );
  }, [device?.last_sync, currentTime]);

  // ==========================================
  // LOADING SCREEN
  // ==========================================
  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-700 border-t-cyan-400" />

          <p className="mt-4 text-sm text-slate-400">
            Loading patient dashboard...
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <PatientNav />

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {/* WELCOME */}
        <section>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-400">
            Patient Dashboard
          </p>

          <h1 className="mt-2 text-3xl font-bold md:text-4xl">
            Welcome, {profile?.full_name || "Patient"}
          </h1>

          <p className="mt-3 max-w-2xl text-slate-400">
            Monitor your smart inhaler usage, estimated
            remaining doses and recent activity.
          </p>
        </section>

        {/* MESSAGE */}
        {message && (
          <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {message}
          </div>
        )}

        {/* NO DEVICE */}
        {!device ? (
          <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800 text-2xl font-bold text-slate-300">
              !
            </div>

            <h2 className="mt-5 text-xl font-semibold">
              No Smart Inhaler Assigned
            </h2>

            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-400">
              Your SIMS-Cloud smart inhaler has not been
              linked to this patient account yet.
            </p>
          </section>
        ) : (
          <>
            {/* TOP CARDS */}
            <section className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard
                title="Today's Usage"
                value={todayUsage.toString()}
                subtitle="recorded activations"
              />

              <SummaryCard
                title="Remaining Doses"
                value={device.remaining_doses.toString()}
                subtitle={`of ${device.total_doses} doses`}
                warning={lowDose}
              />

              <SummaryCard
                title="Last Usage"
                value={
                  lastUsage
                    ? formatTime(lastUsage.used_at)
                    : "No usage"
                }
                subtitle={
                  lastUsage
                    ? formatDate(lastUsage.used_at)
                    : "No record"
                }
              />

              <SummaryCard
                title="Device Status"
                value={
                  isDeviceOnline
                    ? "Online"
                    : "Offline"
                }
                subtitle={device.device_code}
                success={isDeviceOnline}
              />
            </section>

            {/* LOW DOSE ALERT */}
            {/* LOW BATTERY ALERT */}
{lowBattery && (
  <section
    role="alert"
    className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 p-5"
  >
    <div className="flex items-start gap-4">

      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-2xl">
        🪫
      </div>

      <div>
        <h3 className="font-semibold text-red-400">
          Low Battery Alert
        </h3>

        <p className="mt-1 text-sm leading-6 text-slate-300">
          The last recorded battery level was{" "}
          <strong className="text-red-400">
            {batteryPercentage}%
          </strong>.
          Please recharge your smart inhaler
          monitoring device.
        </p>

        <p className="mt-2 text-xs text-slate-400">
          Last updated:{" "}
          {device.battery_updated_at
            ? formatDateTime(device.battery_updated_at)
            : "Unknown"}
        </p>

      </div>
    </div>
  </section>
)}
            {lowDose && (
              <section className="mt-6 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-5">
                <div className="flex items-start gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 font-bold text-amber-400">
                    !
                  </div>

                  <div>
                    <p className="font-semibold text-amber-300">
                      Low Remaining Dose
                    </p>

                    <p className="mt-1 text-sm leading-6 text-slate-400">
                      Your inhaler is estimated to have only{" "}
                      {device.remaining_doses} doses remaining.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* DEVICE + 7 DAY TREND */}
            <section className="mt-8 grid gap-6 lg:grid-cols-3">
              {/* MY DEVICE */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm text-slate-500">
                      My Device
                    </p>

                    <h2 className="mt-1 text-xl font-semibold">
                      {device.device_name ||
                        "SIMS Smart Inhaler"}
                    </h2>
                  </div>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      isDeviceOnline
                        ? "bg-emerald-500/10 text-emerald-400"
                        : "bg-red-500/10 text-red-400"
                    }`}
                  >
                    {isDeviceOnline
                      ? "Online"
                      : "Offline"}
                  </span>
                </div>

                <div className="mt-6 space-y-4">
                  <InfoRow
                    label="Device ID"
                    value={device.device_code}
                  />

                  <InfoRow
                    label="Total Doses"
                    value={device.total_doses.toString()}
                  />

                  <InfoRow
                    label="Remaining"
                    value={device.remaining_doses.toString()}
                  />

                  <InfoRow
                    label="Last Sync"
                    value={
                      device.last_sync
                        ? formatDateTime(device.last_sync)
                        : "No sync"
                    }
                  />
                </div>

    {/* BATTERY MONITORING */}
<div className="mt-6 rounded-xl border border-slate-700 bg-slate-950/50 p-4">

  <div className="flex items-center justify-between">

    <div className="flex items-center gap-2">

      <svg
        width="26"
        height="16"
        viewBox="0 0 28 16"
        fill="none"
        className={batteryTextColor}
        aria-hidden="true"
      >
        <rect
          x="1"
          y="1"
          width="23"
          height="14"
          rx="3"
          stroke="currentColor"
          strokeWidth="1.5"
        />

        <rect
          x="25"
          y="5"
          width="3"
          height="6"
          rx="1"
          fill="currentColor"
        />

        <rect
          x="3"
          y="3"
          width={(batteryPercentage ?? 0) * 0.19}
          height="10"
          rx="1"
          fill="currentColor"
        />
      </svg>

      <span className="text-sm font-medium text-slate-300">
        Battery Level
      </span>

    </div>

    <span
      className={`text-lg font-bold ${batteryTextColor}`}
    >
      {batteryAvailable
        ? `${batteryPercentage}%`
        : "--"}
    </span>

  </div>

  {/* BATTERY PROGRESS BAR */}
  {batteryAvailable && (
    <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-800">

      <div
        className={`h-full rounded-full transition-all duration-700 ${batteryColor}`}
        style={{
          width: `${batteryPercentage}%`,
        }}
      />

    </div>
  )}

  <div className="mt-3 flex items-center justify-between">

    <span
      className={`text-xs font-semibold ${batteryTextColor}`}
    >
      {batteryStatus}
    </span>

  </div>

  <p className="mt-2 text-xs text-slate-400">
    Last updated:{" "}
    {device.battery_updated_at
      ? formatDateTime(device.battery_updated_at)
      : "No battery reading"}
  </p>

</div>
                <div className="mt-6">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400">
                      Dose Level
                    </span>

                    <span
                      className={`font-semibold ${
                        lowDose
                          ? "text-amber-400"
                          : "text-cyan-400"
                      }`}
                    >
                      {Math.round(dosePercentage)}%
                    </span>
                  </div>

                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        lowDose
                          ? "bg-amber-400"
                          : "bg-cyan-400"
                      }`}
                      style={{
                        width: `${dosePercentage}%`,
                      }}
                    />
                  </div>

                  <p className="mt-3 text-xs text-slate-500">
                    {device.remaining_doses} of{" "}
                    {device.total_doses} estimated doses
                    remaining
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    router.push("/patient/device")
                  }
                  className="mt-6 w-full rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-4 py-3 text-sm font-medium text-cyan-400 transition hover:bg-cyan-500/10"
                >
                  View My Device
                </button>
              </div>

              {/* LAST 7 DAYS */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-2">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm text-slate-500">
                      Usage Overview
                    </p>

                    <h2 className="mt-1 text-xl font-semibold">
                      Last 7 Days
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      router.push("/patient/history")
                    }
                    className="w-fit rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-500 hover:text-cyan-400"
                  >
                    View History
                  </button>
                </div>

                <div className="mt-8 flex h-60 items-end justify-between gap-2 sm:gap-3">
                  {weeklyData.map((item) => (
                    <UsageBar
                      key={item.date}
                      day={item.day}
                      date={item.date}
                      value={item.count}
                      max={maxUsage}
                    />
                  ))}
                </div>
              </div>
            </section>

            {/* QUICK OVERVIEW */}{/* SMART INSIGHTS */}
<section className="mt-8 rounded-2xl border border-cyan-500/20 bg-slate-900 p-6">

  <div className="flex flex-wrap items-center justify-between gap-4">

    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
        SIMS-CLOUD ANALYTICS
      </p>

      <h2 className="mt-2 text-2xl font-bold text-white">
        Smart Insights
      </h2>

      <p className="mt-2 text-sm text-slate-400">
        Automated analysis of your recorded inhaler activity.
      </p>
    </div>

    <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-400">
      Pattern Analysis
    </span>

  </div>

  {analysisLoading ? (

    <p className="mt-6 text-sm text-slate-400">
      Analysing usage patterns...
    </p>

  ) : analysisError ? (

    <p className="mt-6 text-sm text-red-400">
      Unable to load smart insights.
    </p>

  ) : (

    <>
      {/* ANALYSIS CARDS */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

        {/* WEEKLY TREND */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

          <p className="text-sm text-slate-400">
            Weekly Trend
          </p>

          <p className="mt-3 text-2xl font-bold text-cyan-400">
            {smartAnalysis.percentageChange === null
              ? "--"
              : `${
                  smartAnalysis.percentageChange > 0
                    ? "+"
                    : ""
                }${smartAnalysis.percentageChange}%`}
          </p>

          <p className="mt-2 text-xs text-slate-400">
            {smartAnalysis.trend}
          </p>

          <p className="mt-2 text-xs text-slate-500">
            {smartAnalysis.last7Days} vs{" "}
            {smartAnalysis.previous7Days} activations
          </p>

        </div>

        {/* DAILY AVERAGE */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

          <p className="text-sm text-slate-400">
            Daily Average
          </p>

          <p className="mt-3 text-2xl font-bold text-cyan-400">
            {smartAnalysis.dailyAverage.toFixed(2)}
          </p>

          <p className="mt-2 text-xs text-slate-400">
            Activations per day
          </p>

          <p className="mt-2 text-xs text-slate-500">
            Last 7 days
          </p>

        </div>

        {/* NIGHT USAGE */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

          <p className="text-sm text-slate-400">
            Night-time Usage
          </p>

          <p className="mt-3 text-2xl font-bold text-violet-400">
            {smartAnalysis.nightUsage}
          </p>

          <p className="mt-2 text-xs text-slate-400">
            10:00 PM – 6:00 AM
          </p>

          <p className="mt-2 text-xs text-slate-500">
            Last 7 days · MYT
          </p>

        </div>

        {/* MONTHLY USAGE */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

          <p className="text-sm text-slate-400">
            30-Day Usage
          </p>

          <p className="mt-3 text-2xl font-bold text-cyan-400">
            {smartAnalysis.last30Days}
          </p>

          <p className="mt-2 text-xs text-slate-400">
            Total activations
          </p>

          <p className="mt-2 text-xs text-slate-500">
            Last 30 days
          </p>

        </div>

      </div>

      {/* AUTOMATIC SUMMARY */}
      {/* PERSONALISED PATTERN ANALYSIS */}
      {SIMULATION_MODE && (
  <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm font-semibold text-amber-400">
    ⚠ SIMULATION MODE — Smart Insights uses
    simulated data for testing only.
  </div>
)}
<section className="mt-8 rounded-2xl border border-cyan-500/20 bg-slate-950/50 p-6">

  {/* HEADER */}
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
        Adaptive Analytics
      </p>

      <h3 className="mt-2 text-xl font-semibold text-white">
        Personalised Pattern Analysis
      </h3>

      <p className="mt-2 text-sm text-slate-400">
        Activity analysis based on your personal
        inhaler usage history.
      </p>
    </div>

    <span className="rounded-full bg-violet-500/10 px-4 py-2 text-xs font-semibold text-violet-400">
      Anomaly Detection
    </span>
  </div>

  {/* ANALYSIS CARDS */}
  <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

    {/* PERSONAL BASELINE */}
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
      <p className="text-sm text-slate-400">
        Personal Baseline
      </p>

      <p className="mt-3 text-3xl font-bold text-cyan-400">
        {smartAnalysis.personalAnalysis.personalBaseline ?? "--"}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Median activations per active day
      </p>
    </div>

    {/* ADAPTIVE THRESHOLD */}
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
      <p className="text-sm text-slate-400">
        Adaptive Threshold
      </p>

      <p className="mt-3 text-3xl font-bold text-violet-400">
        {smartAnalysis.personalAnalysis.adaptiveThreshold ?? "--"}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Personalised detection threshold
      </p>
    </div>

    {/* TODAY ACTIVITY */}
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
      <p className="text-sm text-slate-400">
        Today's Activity
      </p>

      <p className="mt-3 text-3xl font-bold text-cyan-400">
        {smartAnalysis.todayCount}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Recorded activations today
      </p>
    </div>

    {/* ACTIVE DAYS */}
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
      <p className="text-sm text-slate-400">
        Active Days
      </p>

      <p className="mt-3 text-3xl font-bold text-emerald-400">
        {smartAnalysis.personalAnalysis.activeDays}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Previous 28 days
      </p>
    </div>

  </div>

  {/* BASELINE PROGRESS */}
  <div className="mt-6 rounded-xl border border-slate-800 bg-slate-900 p-5">

    <div className="flex items-center justify-between gap-3">
      <p className="font-semibold text-white">
        Baseline Progress
      </p>

      <span className="font-bold text-cyan-400">
        {smartAnalysis.personalAnalysis.baselineProgress}%
      </span>
    </div>

    <div
      role="progressbar"
      aria-label="Baseline progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={
        smartAnalysis.personalAnalysis.baselineProgress
      }
      className="mt-4 h-3 overflow-hidden rounded-full bg-slate-800"
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-violet-500 transition-all duration-700"
        style={{
          width: `${smartAnalysis.personalAnalysis.baselineProgress}%`,
        }}
      />
    </div>

    <p className="mt-3 text-sm text-slate-400">
      {smartAnalysis.personalAnalysis.baselineReady
        ? "Minimum activity history reached. Personalised analysis is available."
        : `${smartAnalysis.personalAnalysis.activeDays} of 7 required active days recorded.`}
    </p>

  </div>

  {/* ANOMALY STATUS */}
  <div
    className={`mt-5 rounded-xl border p-5 ${
      !smartAnalysis.personalAnalysis.baselineReady
        ? "border-blue-500/20 bg-blue-500/5"
        : smartAnalysis.personalAnalysis.anomalyDetected
        ? "border-amber-500/30 bg-amber-500/5"
        : "border-cyan-500/20 bg-cyan-500/5"
    }`}
  >
    <div className="flex items-start gap-4">

      <div
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl font-bold ${
          !smartAnalysis.personalAnalysis.baselineReady
            ? "bg-blue-500/10 text-blue-400"
            : smartAnalysis.personalAnalysis.anomalyDetected
            ? "bg-amber-500/10 text-amber-400"
            : "bg-cyan-500/10 text-cyan-400"
        }`}
      >
        {!smartAnalysis.personalAnalysis.baselineReady
          ? "i"
          : smartAnalysis.personalAnalysis.anomalyDetected
          ? "!"
          : "✓"}
      </div>

      <div>
        <p className="text-xs uppercase tracking-widest text-slate-400">
          Personal Activity Status
        </p>

        <h4
          className={`mt-1 text-lg font-semibold ${
            !smartAnalysis.personalAnalysis.baselineReady
              ? "text-blue-400"
              : smartAnalysis.personalAnalysis.anomalyDetected
              ? "text-amber-400"
              : "text-cyan-400"
          }`}
        >
          {smartAnalysis.personalAnalysis.anomalyStatus}
        </h4>

        <p className="mt-2 text-sm leading-6 text-slate-400">
          {!smartAnalysis.personalAnalysis.baselineReady
            ? "More recorded activity is needed to establish your personal usage baseline."
            : smartAnalysis.personalAnalysis.anomalyDetected
            ? "Today's recorded activity has reached or exceeded your personalised detection threshold."
            : "Today's recorded activity remains below your personalised detection threshold."}
        </p>
      </div>

    </div>
  </div>

  {/* NIGHT PATTERN ANALYSIS */}
  <div className="mt-5 rounded-xl border border-violet-500/20 bg-violet-500/5 p-5">

    <div className="flex items-center gap-3">
      <span className="text-2xl text-violet-400">
        ☾
      </span>

      <h4 className="font-semibold text-violet-400">
        Night-time Pattern Analysis
      </h4>
    </div>

    <div className="mt-4 grid gap-4 sm:grid-cols-2">

      <div>
        <p className="text-sm text-slate-400">
          Recent Night Activity
        </p>

        <p className="mt-1 text-2xl font-bold text-white">
          {smartAnalysis.personalAnalysis.recentNightDays}
          <span className="ml-2 text-sm font-normal text-slate-400">
            days
          </span>
        </p>

        <p className="mt-1 text-xs text-slate-500">
          Last 7 days
        </p>
      </div>

      <div>
        <p className="text-sm text-slate-400">
          Usual Weekly Pattern
        </p>

        <p className="mt-1 text-2xl font-bold text-white">
          {smartAnalysis.personalAnalysis.usualNightDays ?? "--"}
          <span className="ml-2 text-sm font-normal text-slate-400">
            days
          </span>
        </p>

        <p className="mt-1 text-xs text-slate-500">
          Median of previous 3 weeks
        </p>
      </div>

    </div>

    <p className="mt-4 text-sm leading-6 text-slate-400">
      {!smartAnalysis.personalAnalysis.nightBaselineReady
        ? "More historical activity is needed for night-time pattern comparison."
        : smartAnalysis.personalAnalysis.nightPatternChanged
        ? "An increase in night-time activity frequency has been detected."
        : "No unusual increase in night-time activity frequency detected."}
    </p>

  </div>
  {/* AI SIMULATION CONTROL PANEL */}
{process.env.NODE_ENV === "development" && (

  <section className="mt-6 rounded-2xl border border-violet-500/30 bg-slate-950 p-6">

    <div className="flex flex-wrap items-center justify-between gap-3">

      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-400">
          SIMS-Cloud Laboratory
        </p>

        <h3 className="mt-2 text-xl font-bold text-white">
          AI Simulation Control
        </h3>

        <p className="mt-2 text-sm text-slate-400">
          Compare machine learning responses
          across different activity patterns.
        </p>
      </div>

      <span className="rounded-full bg-violet-500/10 px-4 py-2 text-xs font-semibold text-violet-400">
        Development Mode
      </span>

    </div>

    <div className="mt-6 grid gap-4 md:grid-cols-3">

      {/* REAL DATA */}
      <button
        type="button"
        onClick={() => setSimulationType("REAL")}
        aria-pressed={simulationType === "REAL"}
        className={`rounded-xl border p-5 text-left transition-all ${
          simulationType === "REAL"
            ? "border-cyan-400 bg-cyan-500/10"
            : "border-slate-700 bg-slate-900 hover:border-cyan-400"
        }`}
      >

        <p className="font-bold text-cyan-400">
          ● Real Data
        </p>

        <p className="mt-2 text-sm text-slate-400">
          Live recorded activity from Supabase.
        </p>

      </button>

      {/* NORMAL SIMULATION */}
      <button
        type="button"
        onClick={() => setSimulationType("NORMAL")}
        aria-pressed={simulationType === "NORMAL"}
        className={`rounded-xl border p-5 text-left transition-all ${
          simulationType === "NORMAL"
            ? "border-emerald-400 bg-emerald-500/10"
            : "border-slate-700 bg-slate-900 hover:border-emerald-400"
        }`}
      >

        <p className="font-bold text-emerald-400">
          ✓ Normal Pattern
        </p>

        <p className="mt-2 text-sm text-slate-400">
          Three simulated activations spread
          throughout the day.
        </p>

        <p className="mt-3 text-xs text-emerald-400">
          8:00 AM · 2:00 PM · 8:00 PM
        </p>

      </button>

      {/* ANOMALY SIMULATION */}
      <button
        type="button"
        onClick={() => setSimulationType("ANOMALY")}
        aria-pressed={simulationType === "ANOMALY"}
        className={`rounded-xl border p-5 text-left transition-all ${
          simulationType === "ANOMALY"
            ? "border-amber-400 bg-amber-500/10"
            : "border-slate-700 bg-slate-900 hover:border-amber-400"
        }`}
      >

        <p className="font-bold text-amber-400">
          ⚠ Unusual Pattern
        </p>

        <p className="mt-2 text-sm text-slate-400">
          Three simulated activations within
          ten minutes.
        </p>

        <p className="mt-3 text-xs text-amber-400">
          8:00 AM · 8:05 AM · 8:10 AM
        </p>

      </button>

    </div>

    {SIMULATION_MODE && (
      <div className="mt-5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
        <p className="text-sm font-semibold text-amber-400">
          Simulation Active — {simulationType}
        </p>

        <p className="mt-2 text-xs text-slate-400">
          Smart Insights is using simulated activity.
          No simulated records are written to Supabase.
        </p>
      </div>
    )}

  </section>

)}
{/* AI PATTERN INTELLIGENCE */}
<section className="mt-6 rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-950/30 to-slate-950 p-6">

  {/* HEADER */}
  <div className="flex flex-wrap items-center justify-between gap-4">

    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-400">
        Machine Learning Analytics
      </p>

      <h3 className="mt-2 text-xl font-bold text-white">
        AI Pattern Intelligence
      </h3>

      <p className="mt-2 text-sm text-slate-400">
        Machine learning analysis of your recorded
        inhaler activity patterns.
      </p>
    </div>

    <span className="rounded-full border border-violet-500/20 bg-violet-500/10 px-4 py-2 text-xs font-semibold text-violet-400">
      Isolation Forest
    </span>

  </div>

  {/* ML CARDS */}
  <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

    {/* ANOMALY SCORE */}
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5">

      <p className="text-sm text-slate-400">
        Anomaly Score
      </p>

      <p
        className={`mt-3 text-3xl font-bold ${
          smartAnalysis.mlAnalysis.status === "Unusual pattern"
            ? "text-amber-400"
            : "text-violet-400"
        }`}
      >
        {smartAnalysis.mlAnalysis.score === null
          ? "--"
          : smartAnalysis.mlAnalysis.score.toFixed(3)}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Anomaly scale 0–1
      </p>

    </div>

    {/* TRAINING DATA */}
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5">

      <p className="text-sm text-slate-400">
        Training Data
      </p>

      <p className="mt-3 text-3xl font-bold text-cyan-400">
        {smartAnalysis.mlAnalysis.n}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Eligible historical days
      </p>

    </div>

    {/* DECISION TREES */}
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5">

      <p className="text-sm text-slate-400">
        Isolation Trees
      </p>

      <p className="mt-3 text-3xl font-bold text-emerald-400">
        128
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Configured ensemble size
      </p>

    </div>

    {/* FEATURES */}
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5">

      <p className="text-sm text-slate-400">
        Behavioural Features
      </p>

      <p className="mt-3 text-3xl font-bold text-purple-400">
        3
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Activity characteristics
      </p>

    </div>

  </div>

  {/* ML LEARNING PROGRESS */}
  <div className="mt-6 rounded-xl border border-slate-800 bg-slate-900/70 p-5">

    <div className="flex items-center justify-between gap-3">

      <p className="font-semibold text-white">
        ML Training Data Progress
      </p>

      <span className="font-bold text-violet-400">
        {Math.min(
          100,
          Math.round(
            (smartAnalysis.mlAnalysis.n / 14) * 100
          )
        )}%
      </span>

    </div>

    <div
      role="progressbar"
      aria-label="ML training data progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(
        100,
        Math.round(
          (smartAnalysis.mlAnalysis.n / 14) * 100
        )
      )}
      className="mt-4 h-3 overflow-hidden rounded-full bg-slate-800"
    >

      <div
        className="h-full rounded-full bg-gradient-to-r from-violet-500 via-purple-500 to-cyan-400 transition-all duration-700"
        style={{
          width: `${Math.min(
            100,
            (smartAnalysis.mlAnalysis.n / 14) * 100
          )}%`,
        }}
      />

    </div>

    <p className="mt-3 text-sm text-slate-400">
      {smartAnalysis.mlAnalysis.n >= 14
        ? "Minimum training data quantity reached. Pattern variety is also required."
        : `${smartAnalysis.mlAnalysis.n} of 14 required historical days available.`}
    </p>

  </div>

  {/* ML DETECTION STATUS */}
  <div
    className={`mt-5 rounded-xl border p-5 ${
      smartAnalysis.mlAnalysis.status === "Unusual pattern"
        ? "border-amber-500/30 bg-amber-500/5"
        : smartAnalysis.mlAnalysis.score === null
        ? "border-blue-500/20 bg-blue-500/5"
        : "border-cyan-500/20 bg-cyan-500/5"
    }`}
  >

    <div className="flex items-start gap-4">

      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-2xl text-violet-400">
        ✧
      </div>

      <div>

        <p className="text-xs uppercase tracking-widest text-slate-400">
          AI Detection Status
        </p>

        <h4
          className={`mt-2 text-lg font-bold ${
            smartAnalysis.mlAnalysis.status === "Unusual pattern"
              ? "text-amber-400"
              : smartAnalysis.mlAnalysis.score === null
              ? "text-blue-400"
              : "text-cyan-400"
          }`}
        >
          {smartAnalysis.mlAnalysis.status}
        </h4>

        <p className="mt-2 text-sm leading-6 text-slate-400">

          {smartAnalysis.mlAnalysis.status ===
          "Building ML baseline"
            ? "The model requires more historical activity to establish your individual usage patterns."

            : smartAnalysis.mlAnalysis.status ===
              "Unusual pattern"
            ? "The machine learning model has identified an unusual combination of recorded activity characteristics."

            : smartAnalysis.mlAnalysis.status ===
              "Insufficient pattern variety"
            ? "More varied historical activity is required to perform pattern analysis."

            : smartAnalysis.mlAnalysis.status ===
              "No activity today"
            ? "No activations have been recorded today for analysis."

            : "The model has not flagged an unusual activity pattern today."}

        </p>

      </div>

    </div>

  </div>

  {/* FEATURES ANALYSED */}
  <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/60 p-5">

    <h4 className="font-semibold text-white">
      Analysed Behavioural Features
    </h4>

    <div className="mt-4 grid gap-4 md:grid-cols-3">

      <div className="rounded-xl bg-slate-950/60 p-4">

        <p className="font-semibold text-cyan-400">
          Daily Frequency
        </p>

        <p className="mt-2 text-xs leading-5 text-slate-400">
          Number of recorded activations during
          comparable daily time periods.
        </p>

      </div>

      <div className="rounded-xl bg-slate-950/60 p-4">

        <p className="font-semibold text-violet-400">
          Night-time Activity
        </p>

        <p className="mt-2 text-xs leading-5 text-slate-400">
          Activations recorded between
          10 PM and 6 AM.
        </p>

      </div>

      <div className="rounded-xl bg-slate-950/60 p-4">

        <p className="font-semibold text-amber-400">
          Rapid Activations
        </p>

        <p className="mt-2 text-xs leading-5 text-slate-400">
          Consecutive activations occurring
          within 15 minutes.
        </p>

      </div>

    </div>

  </div>

  {/* ML DISCLAIMER */}
  <p className="mt-5 text-xs leading-5 text-slate-500">
    This experimental machine learning model uses
    recorded device activity to identify unusual
    patterns. The anomaly score does not represent
    medical risk or predict an asthma attack.
    Results may be affected by incomplete records.
  </p>

</section>
  {/* DISCLAIMER */}
  <p className="mt-5 text-xs leading-5 text-slate-500">
    Personalised analysis uses statistical detection
    based on recorded activations. Missing device
    data may affect the results. Detection thresholds
    are experimental and do not represent prescribed
    dosage limits or medical assessments.
  </p>

</section>
      {/* USAGE PATTERN DETECTION */}
<div className="mt-6">

  <div className="flex items-center justify-between gap-3">

    <h3 className="text-lg font-semibold text-white">
      Usage Pattern Detection
    </h3>

    <span className="rounded-full bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-400">
      Automated Analysis
    </span>

  </div>

  <div className="mt-4 space-y-3">

    {smartAnalysis.patternAlerts.length === 0 ? (

      <div className="rounded-xl border border-slate-700 bg-slate-950/50 p-5">

        <p className="font-semibold text-slate-300">
          No Pattern Changes Flagged
        </p>

        <p className="mt-2 text-sm text-slate-400">
          No changes matched the current detection rules.
        </p>

      </div>

    ) : (

      smartAnalysis.patternAlerts.map((alert) => (

        <div
          key={alert.title}
          className={`rounded-xl border p-5 ${
            alert.type === "attention"
              ? "border-amber-500/30 bg-amber-500/5"
              : "border-blue-500/30 bg-blue-500/5"
          }`}
        >

          <div className="flex items-start gap-4">

            <div
              aria-hidden="true"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl font-bold ${
                alert.type === "attention"
                  ? "bg-amber-500/10 text-amber-400"
                  : "bg-blue-500/10 text-blue-400"
              }`}
            >
              {alert.type === "attention" ? "!" : "i"}
            </div>

            <div>

              <p
                className={`font-semibold ${
                  alert.type === "attention"
                    ? "text-amber-300"
                    : "text-blue-300"
                }`}
              >
                {alert.title}
              </p>

              <p className="mt-2 text-sm leading-6 text-slate-400">
                {alert.message}
              </p>

            </div>

          </div>

        </div>

      ))

    )}

  </div>

</div>
      <div className="mt-6 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-5">

        <div className="flex items-center gap-3">

          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-xl text-cyan-400">
            ✦
          </div>

          <div>
            <h3 className="font-semibold text-cyan-300">
              Personalised Usage Summary
            </h3>

            <p className="text-xs text-slate-400">
              Based on recorded activity
            </p>
          </div>

        </div>

        <div className="mt-5 space-y-4">

          {smartAnalysis.insights.map((insight, index) => (

            <div
              key={index}
              className="flex items-start gap-3"
            >

              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-cyan-400" />

              <p className="text-sm leading-6 text-slate-300">
                {insight}
              </p>

            </div>

          ))}

        </div>

      </div>

      <p className="mt-4 text-xs leading-5 text-slate-500">
        Analysis includes today and uses Malaysia time.
        Recorded activations may not reflect actual
        inhalations. These insights are for monitoring
        purposes only and do not provide a medical diagnosis.
      </p>

    </>

  )}

</section>
            <section className="mt-8 grid gap-5 md:grid-cols-3">
              <QuickCard
                title="Total Recorded Usage"
                value={totalUsage.toString()}
                description="Available activation records"
              />

              <QuickCard
                title="Smart Inhaler"
                value={device.device_code}
                description={
                  device.device_name ||
                  "SIMS Smart Inhaler"
                }
              />

              <QuickCard
                title="Estimated Dose Level"
                value={`${Math.round(dosePercentage)}%`}
                description={
                  lowDose
                    ? "Low remaining dose"
                    : "Dose level available"
                }
              />
            </section>

            {/* RECENT ACTIVITY */}
            <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-slate-500">
                    Recent Activity
                  </p>

                  <h2 className="mt-1 text-xl font-semibold">
                    Inhaler Usage
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    router.push("/patient/history")
                  }
                  className="w-fit rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 transition hover:border-cyan-500 hover:text-cyan-400"
                >
                  View All History
                </button>
              </div>

              <div className="mt-6 overflow-x-auto">
                <table className="w-full min-w-[650px] text-left">
                  <thead>
                    <tr className="border-b border-slate-800 text-sm text-slate-500">
                      <th className="pb-4 font-medium">
                        Date
                      </th>

                      <th className="pb-4 font-medium">
                        Time
                      </th>

                      <th className="pb-4 font-medium">
                        Activity
                      </th>

                      <th className="pb-4 font-medium">
                        Remaining Dose
                      </th>
                    </tr>
                  </thead>

                  <tbody className="text-sm">
                    {usage.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-10 text-center text-slate-500"
                        >
                          No inhaler usage history available.
                        </td>
                      </tr>
                    ) : (
                      usage.slice(0, 5).map((item) => (
                        <tr
                          key={item.id}
                          className="border-b border-slate-800/70"
                        >
                          <td className="py-4 text-slate-300">
                            {formatDate(item.used_at)}
                          </td>

                          <td className="py-4 font-medium text-white">
                            {formatTime(item.used_at)}
                          </td>

                          <td className="py-4">
                            <span
                              className={`rounded-full px-3 py-1 text-xs font-medium ${
                                item.activation_detected
                                  ? "bg-cyan-500/10 text-cyan-400"
                                  : "bg-slate-800 text-slate-400"
                              }`}
                            >
                              {item.activation_detected
                                ? "Inhaler Used"
                                : "Sensor Event"}
                            </span>
                          </td>

                          <td className="py-4 text-slate-300">
                            {item.remaining_doses ?? "-"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* DISCLAIMER */}
            <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <p className="text-sm leading-6 text-slate-400">
                SIMS-Cloud records smart inhaler usage to
                support monitoring of usage patterns and
                estimated remaining doses. The information
                displayed does not replace professional
                medical assessment or treatment advice.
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
  warning = false,
  success = false,
}: {
  title: string;
  value: string;
  subtitle: string;
  warning?: boolean;
  success?: boolean;
}) {
  let valueClass = "text-white";

  if (warning) {
    valueClass = "text-amber-400";
  } else if (success) {
    valueClass = "text-emerald-400";
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <p className="text-sm text-slate-500">
        {title}
      </p>

      <p className={`mt-3 text-3xl font-bold ${valueClass}`}>
        {value}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        {subtitle}
      </p>
    </div>
  );
}

// ==========================================
// INFO ROW
// ==========================================
function InfoRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-5 border-b border-slate-800 pb-4">
      <span className="text-sm text-slate-400">
        {label}
      </span>

      <span className="text-right text-sm font-medium text-white">
        {value}
      </span>
    </div>
  );
}

// ==========================================
// QUICK CARD
// ==========================================
function QuickCard({
  title,
  value,
  description,
}: {
  title: string;
  value: string;
  description: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <p className="text-sm text-slate-500">
        {title}
      </p>

      <p className="mt-2 break-words text-2xl font-bold text-white">
        {value}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        {description}
      </p>
    </div>
  );
}

// ==========================================
// 7 DAY BAR
// ==========================================
function UsageBar({
  day,
  date,
  value,
  max,
}: {
  day: string;
  date: string;
  value: number;
  max: number;
}) {
  const height =
    value === 0
      ? 4
      : Math.max(
          12,
          Math.round((value / max) * 100)
        );

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-end">
      <span className="mb-2 text-xs font-semibold text-cyan-400">
        {value}
      </span>

      <div className="flex h-36 w-full items-end justify-center sm:h-40">
        <div
          className="w-full max-w-10 rounded-t-lg bg-cyan-500 transition-all"
          style={{
            height: `${height}%`,
          }}
        />
      </div>

      <span className="mt-3 text-[11px] font-medium text-slate-400 sm:text-xs">
        {day}
      </span>

      <span className="mt-1 hidden text-[10px] text-slate-600 sm:block">
        {date}
      </span>
    </div>
  );
}

// ==========================================
// DATE / TIME FORMAT
// ==========================================
function formatTime(dateString: string) {
  return new Date(dateString).toLocaleTimeString(
    "en-MY",
    {
      hour: "2-digit",
      minute: "2-digit",
    }
  );
}

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleDateString(
    "en-MY",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }
  );
}

function formatDateTime(dateString: string) {
  return new Date(dateString).toLocaleString(
    "en-MY",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }
  );
}