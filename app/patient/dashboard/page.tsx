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

// SMART USAGE ANALYSIS

const smartAnalysis = useMemo(() => {
  return analyzeInhalerUsage(analysisData);
}, [analysisData]);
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

{/* SMART USAGE INSIGHTS */}

<section className="mt-8 rounded-2xl border border-cyan-500/20 bg-slate-900 p-6">

  {/* AI HEADER */}

  <div className="flex items-start gap-4">

    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-500/15 text-2xl text-violet-400">
      ✦
    </div>

    <div>

      <h2 className="text-2xl font-bold text-white">
        AI-Powered Usage Insights
      </h2>

      <p className="mt-2 text-sm leading-6 text-slate-400">
        Our AI learns how often you press your
        inhaler and checks for changes in your
        usual pattern.
      </p>

    </div>

  </div>

  {analysisLoading ? (

    <p className="mt-6 text-sm text-slate-400">
      Checking your usage...
    </p>

  ) : analysisError ? (

    <p className="mt-6 text-sm text-red-400">
      Unable to check your usage right now.
    </p>

  ) : (

    <>

      {/* AI STATUS */}

      {smartAnalysis.todayCount === 0 ? (

        <div className="mt-6 rounded-xl border border-slate-700 bg-slate-950/50 p-5">

          <div className="flex items-start gap-4">

            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xl text-slate-300">
              ○
            </div>

            <div>

              <h3 className="text-lg font-semibold text-white">
                No Usage Recorded Today
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-400">
                Your usage summary will update when
                new inhaler presses are recorded.
              </p>

            </div>

          </div>

        </div>

      ) : smartAnalysis.mlAnalysis.status ===
          "Unusual pattern" ? (

        <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-5">

          <div className="flex items-start gap-4">

            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-xl font-bold text-amber-400">
              !
            </div>

            <div>

              <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
                AI Usage Alert
              </p>

              <h3 className="mt-2 text-lg font-bold text-amber-300">
                Unusual Pattern Detected
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-300">
                The number of inhaler presses or
                the time between them differs
                from your usual pattern.
              </p>

              <p className="mt-2 text-sm text-slate-400">
                Check your recent usage history
                for more details.
              </p>

            </div>

          </div>

        </div>

      ) : smartAnalysis.mlAnalysis.score === null ? (

        <div className="mt-6 rounded-xl border border-blue-500/30 bg-blue-500/10 p-5">

          <div className="flex items-start gap-4">

            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-500/20 text-xl text-blue-400">
              ✦
            </div>

            <div>

              <h3 className="text-lg font-bold text-blue-400">
                AI is Learning
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-300">
                We need more recorded activity
                to understand your usual inhaler
                usage pattern.
              </p>

              <p className="mt-2 text-sm text-slate-400">
                Your records are being collected
                automatically.
              </p>

            </div>

          </div>

        </div>

      ) : (

        <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5">

          <div className="flex items-start gap-4">

            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-xl font-bold text-emerald-400">
              ✓
            </div>

            <div>

              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
                AI Monitoring
              </p>

              <h3 className="mt-2 text-lg font-bold text-emerald-400">
                No Unusual Pattern Detected
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-300">
                AI has not detected an unusual
                pattern in your recorded presses
                today.
              </p>

            </div>

          </div>

        </div>

      )}

      {/* HOW AI WORKS */}

      <details className="mt-5 rounded-xl border border-slate-800 bg-slate-950/50 p-4">

        <summary className="cursor-pointer text-sm font-semibold text-violet-400">
          How does our AI work?
        </summary>

        <div className="mt-4 space-y-4">

          <div>

            <p className="font-semibold text-white">
              1. Learn your usual pattern
            </p>

            <p className="mt-1 text-sm leading-6 text-slate-400">
              AI learns from your previous
              inhaler usage records.
            </p>

          </div>

          <div>

            <p className="font-semibold text-white">
              2. Check your usage
            </p>

            <p className="mt-1 text-sm leading-6 text-slate-400">
              AI checks how often you press
              your inhaler and how close
              together the presses are.
            </p>

          </div>

          <div>

            <p className="font-semibold text-white">
              3. Highlight unusual changes
            </p>

            <p className="mt-1 text-sm leading-6 text-slate-400">
              If AI detects an unusual pattern,
              a message will appear on your
              dashboard.
            </p>

          </div>

          <p className="text-xs leading-5 text-slate-400">
            AI checks recorded presses only.
            It cannot confirm inhalation, assess
            your health or predict an asthma attack.
          </p>

        </div>

      </details>
{/* WEEKLY COMPARISON */}

<div className="mt-8">

  <h3 className="text-lg font-semibold text-white">
    Weekly Comparison
  </h3>

  <p className="mt-1 text-sm text-slate-400">
    Compare your recorded inhaler usage.
  </p>

  <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">

    {/* LAST 7 DAYS */}

    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

      <p className="text-sm text-slate-400">
        Last 7 Days
      </p>

      <p className="mt-3 text-3xl font-bold text-cyan-400">
        {smartAnalysis.last7Days}
      </p>

      <p className="mt-2 text-xs text-slate-400">
        Recorded presses
      </p>

    </div>

    {/* PREVIOUS 7 DAYS */}

    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

      <p className="text-sm text-slate-400">
        Previous 7 Days
      </p>

      <p className="mt-3 text-3xl font-bold text-white">
        {smartAnalysis.previous7Days}
      </p>

      <p className="mt-2 text-xs text-slate-400">
        Recorded presses
      </p>

    </div>

    {/* WEEKLY SUMMARY */}

    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

      <p className="text-sm text-slate-400">
        Weekly Summary
      </p>

      <p className="mt-3 text-2xl font-bold text-cyan-400">

        {smartAnalysis.last7Days === 0 &&
         smartAnalysis.previous7Days === 0

          ? "No records"

          : smartAnalysis.last7Days ===
            smartAnalysis.previous7Days

          ? "No change"

          : smartAnalysis.last7Days >
            smartAnalysis.previous7Days

          ? `↑ ${
              smartAnalysis.last7Days -
              smartAnalysis.previous7Days
            } more presses`

          : `↓ ${
              smartAnalysis.previous7Days -
              smartAnalysis.last7Days
            } fewer presses`}

      </p>

      <p className="mt-2 text-xs text-slate-400">
        Compared with the previous 7 days
      </p>

    </div>

  </div>

</div>

      {/* IMPORTANT CHANGES */}

      {smartAnalysis.patternAlerts
        .filter(
          (alert) =>
            alert.type === "attention" &&
            !/night|nocturnal/i.test(
              alert.title + " " + alert.message
            )
        )
        .map((alert, index) => (

          <div
            key={index}
            className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4"
          >

            <p className="font-semibold text-amber-300">
              {alert.title}
            </p>

            <p className="mt-2 text-sm text-slate-300">
              {alert.message}
            </p>

          </div>

        ))}

      {/* VIEW HISTORY */}

      <button
        type="button"
        onClick={() =>
          router.push("/patient/history")
        }
        className="mt-6 w-full rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-4 py-3 text-sm font-semibold text-cyan-400 transition hover:bg-cyan-500/10"
      >
        View Usage History →
      </button>

      {/* DISCLAIMER */}

      <p className="mt-5 text-xs leading-5 text-slate-400">
        This summary uses recorded inhaler presses.
        It cannot confirm actual inhalation or
        diagnose a medical condition.
      </p>

    </>

  )}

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