"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import DoctorNav from "@/app/components/DoctorNav";

import {
  analyzeInhalerUsage,
  type UsageRecord,
} from "@/lib/inhalerAnalysis";

// ==========================================
// TYPES
// ==========================================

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
  sensor_value: number | null;
  activation_detected: boolean;
  remaining_doses: number | null;
  used_at: string | null;
};

// ==========================================
// LOAD 30 DAYS OF ANALYSIS DATA
// ==========================================

async function loadAnalysisData(
  patientId: string,
  deviceId: string,
  now: number
): Promise<UsageRecord[]> {

  const offset = 8 * 60 * 60 * 1000;
  const day = 86400000;

  const startTime =
    Math.floor((now + offset) / day) * day
    - offset
    - 29 * day;

  const records: UsageRecord[] = [];

  let lastId: number | null = null;

  while (true) {

    let query = supabase
      .from("inhaler_usage")
      .select("id, activation_detected, used_at")
      .eq("patient_id", patientId)
      .eq("device_id", deviceId)
      .eq("activation_detected", true)
      .gte("used_at", new Date(startTime).toISOString())
      .lte("used_at", new Date(now).toISOString())
      .order("id", { ascending: true })
      .limit(500);

    if (lastId !== null) {
      query = query.gt("id", lastId);
    }

    const { data, error } = await query;

    if (error) throw error;

    if (!data || data.length === 0) break;

    const nextId: number = data[data.length - 1].id;

    if (
      !Number.isSafeInteger(nextId) ||
      (lastId !== null && nextId <= lastId)
    ) {
      throw new Error("Invalid usage record ID");
    }

    records.push(...data);

    lastId = nextId;
  }

  return records;
}

// ==========================================
// MAIN PAGE
// ==========================================

export default function PatientDetailPage() {

  const params = useParams();
  const patientId = params.patientId as string;

  return (
    <PatientDetails
      key={patientId}
      patientId={patientId}
    />
  );
}

function PatientDetails({
  patientId,
}: {
  patientId: string;
}) {

  const router = useRouter();

  const [patient, setPatient] =
    useState<Profile | null>(null);

  const [device, setDevice] =
    useState<Device | null>(null);

  const [usage, setUsage] =
    useState<Usage[]>([]);

  const [analysisData, setAnalysisData] =
    useState<UsageRecord[]>([]);

  const [analysisTime, setAnalysisTime] =
    useState(Date.now());

  const [totalUsage, setTotalUsage] =
    useState<number | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [message, setMessage] =
    useState("");

  const [currentTime, setCurrentTime] =
    useState(Date.now());

  const [refreshKey, setRefreshKey] =
    useState(0);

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
    (currentTime + 8 * 60 * 60 * 1000) /
    86400000
  );

  // ==========================================
  // LOAD PATIENT + REALTIME
  // ==========================================

  useEffect(() => {

    if (!patientId) return;

    let active = true;
    let busy = false;
    let queued = false;

    let channel:
      ReturnType<typeof supabase.channel> | null = null;

    let selectedDeviceId: string | null = null;

    async function loadActivity(deviceId: string) {

      if (!active) return;

      if (busy) {
        queued = true;
        return;
      }

      busy = true;

      try {

        const now = Date.now();

        const [
          historyResult,
          analysisRecords,
          totalResult,
        ] = await Promise.all([

          supabase
            .from("inhaler_usage")
            .select(
              "id, sensor_value, activation_detected, remaining_doses, used_at"
            )
            .eq("patient_id", patientId)
            .eq("device_id", deviceId)
            .order("used_at", {
              ascending: false,
              nullsFirst: false,
            })
            .order("id", {
              ascending: false,
            })
            .limit(100),

          loadAnalysisData(
            patientId,
            deviceId,
            now
          ),

          supabase
            .from("inhaler_usage")
            .select("id", {
              count: "exact",
              head: true,
            })
            .eq("patient_id", patientId)
            .eq("device_id", deviceId)
            .eq("activation_detected", true),

        ]);

        if (!active) return;

        if (historyResult.error) {
          throw historyResult.error;
        }

        setUsage(historyResult.data || []);

        setAnalysisData(analysisRecords);

        setAnalysisTime(now);

        setTotalUsage(
          totalResult.error
            ? null
            : totalResult.count
        );

        setMessage("");

      } catch (error) {

        console.error("Activity error:", error);

        if (active) {
          setMessage(
            "Unable to load patient activity."
          );
        }

      } finally {

        busy = false;

        if (queued && active) {
          queued = false;
          void loadActivity(deviceId);
        }
      }
    }

    async function setupPatient() {

      try {

        setLoading(true);
        setMessage("");

        // ==========================================
        // CHECK LOGIN
        // ==========================================

        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!active) return;

        if (!user) {
          router.replace("/login");
          return;
        }

        // ==========================================
        // VERIFY DOCTOR
        // ==========================================

        const {
          data: doctorProfile,
          error: doctorError,
        } = await supabase
          .from("profiles")
          .select("id, full_name, role")
          .eq("id", user.id)
          .single();

        if (!active) return;

        if (doctorError || !doctorProfile) {
          setMessage(
            "Unable to verify doctor account."
          );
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

        // ==========================================
        // VERIFY DOCTOR-PATIENT ASSIGNMENT
        // ==========================================

        const {
          data: assignment,
          error: assignmentError,
        } = await supabase
          .from("doctor_patients")
          .select("patient_id")
          .eq("doctor_id", user.id)
          .eq("patient_id", patientId)
          .limit(1)
          .maybeSingle();

        if (!active) return;

        if (assignmentError) {

          console.error(
            "Assignment error:",
            assignmentError
          );

          setMessage(
            "Unable to verify patient assignment."
          );

          return;
        }

        if (!assignment) {
          setMessage(
            "This patient is not assigned to your account."
          );
          return;
        }

        // ==========================================
        // GET PATIENT PROFILE
        // ==========================================

        const {
          data: patientData,
          error: patientError,
        } = await supabase
          .from("profiles")
          .select("id, full_name, role")
          .eq("id", patientId)
          .eq("role", "patient")
          .maybeSingle();

        if (!active) return;

        if (patientError || !patientData) {
          setMessage(
            "Unable to load patient information."
          );
          return;
        }

        setPatient(patientData);

        // ==========================================
        // GET DEVICE + BATTERY INFORMATION
        // ==========================================

        const {
          data: deviceData,
          error: deviceError,
        } = await supabase
          .from("devices")
          .select(
            "id, device_code, device_name, total_doses, remaining_doses, status, last_sync, battery_percentage, battery_updated_at"
          )
          .eq("patient_id", patientId)
          .order("id", { ascending: true })
          .limit(1)
          .maybeSingle();

        if (!active) return;

        if (deviceError) {

          console.error(
            "Device error:",
            deviceError
          );

          setMessage(
            "Unable to load patient device."
          );

          return;
        }

        setDevice(deviceData || null);

        if (!deviceData) {
          return;
        }

        selectedDeviceId = deviceData.id;

        // ==========================================
        // LOAD PATIENT ACTIVITY
        // ==========================================

        await loadActivity(deviceData.id);

        if (!active) return;

        // ==========================================
        // SUPABASE REALTIME
        // ==========================================

        channel = supabase
          .channel(
            `doctor-patient-detail-${patientId}`
          )
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "inhaler_usage",
              filter: `patient_id=eq.${patientId}`,
            },
            (payload) => {

              if (
                active &&
                payload.new.device_id === deviceData.id
              ) {
                void loadActivity(deviceData.id);
              }

            }
          )
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "inhaler_usage",
              filter: `patient_id=eq.${patientId}`,
            },
            () => {

              if (active) {
                void loadActivity(deviceData.id);
              }

            }
          )
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "devices",
              filter: `patient_id=eq.${patientId}`,
            },
            (payload) => {

              const updatedDevice =
                payload.new as Device;

              if (
                active &&
                updatedDevice.id === deviceData.id
              ) {
                setDevice(updatedDevice);
              }

            }
          )
          .subscribe((status) => {

            if (
              active &&
              status === "SUBSCRIBED"
            ) {
              void loadActivity(deviceData.id);
            }

          });

      } catch (error) {

        console.error("Patient error:", error);

        if (active) {
          setMessage(
            "Something went wrong while loading patient data."
          );
        }

      } finally {

        if (active) {
          setLoading(false);
        }

      }
    }

    void setupPatient();

    const handleFocus = () => {

      if (active && selectedDeviceId) {
        void loadActivity(selectedDeviceId);
      }

    };

    window.addEventListener("focus", handleFocus);

    return () => {

      active = false;

      window.removeEventListener(
        "focus",
        handleFocus
      );

      if (channel) {
        void supabase.removeChannel(channel);
      }

    };

  }, [patientId, router, refreshKey, analysisDay]);

  // ==========================================
  // DOCTOR SMART ANALYSIS
  // ==========================================

  const smartAnalysis = useMemo(() => {

    return analyzeInhalerUsage(
      analysisData,
      analysisTime
    );

  }, [analysisData, analysisTime]);

  // ==========================================
  // TODAY USAGE
  // ==========================================

  const todayUsage = smartAnalysis.todayCount;

  // ==========================================
  // LAST USAGE
  // ==========================================

  const lastUsage = useMemo(() => {

    return usage.find(
      (item) =>
        item.activation_detected &&
        item.used_at !== null &&
        Date.parse(item.used_at) <= analysisTime
    );

  }, [usage, analysisTime]);

  // ==========================================
  // WEEKLY CHART
  // ==========================================

  const weeklyData = useMemo(() => {

    const result = [];

    for (let i = 6; i >= 0; i--) {

      const date = new Date(
        analysisTime - i * 86400000
      );

      result.push({

        day: date.toLocaleDateString("en-MY", {
          weekday: "short",
          timeZone: "Asia/Kuala_Lumpur",
        }),

        date: date.toLocaleDateString("en-MY", {
          day: "2-digit",
          month: "short",
          timeZone: "Asia/Kuala_Lumpur",
        }),

        count: smartAnalysis.dailyCounts[i] ?? 0,

      });

    }

    return result;

  }, [smartAnalysis, analysisTime]);

  const maxUsage = Math.max(
    ...weeklyData.map((item) => item.count),
    1
  );

  // ==========================================
  // DEVICE ONLINE STATUS
  // ==========================================

  const DEVICE_OFFLINE_AFTER = 8000;

  const isDeviceOnline = useMemo(() => {

    if (!device?.last_sync) return false;

    const lastSyncTime =
      new Date(device.last_sync).getTime();

    if (Number.isNaN(lastSyncTime)) {
      return false;
    }

    const age = currentTime - lastSyncTime;

    return age >= -2000 &&
      age <= DEVICE_OFFLINE_AFTER;

  }, [device?.last_sync, currentTime]);

  // ==========================================
  // BATTERY MONITORING
  // ==========================================

  const batteryPercentage =
    device?.battery_percentage ?? null;

  const hasBattery =
    batteryPercentage !== null &&
    Number.isFinite(batteryPercentage) &&
    batteryPercentage >= 0 &&
    batteryPercentage <= 100;

  const lowBattery =
    hasBattery &&
    batteryPercentage !== null &&
    batteryPercentage < 20;

  const batteryStatus =
    !hasBattery || batteryPercentage === null
      ? "Not Available"
      : batteryPercentage < 20
      ? "Low Battery"
      : batteryPercentage <= 50
      ? "Medium"
      : "Good";

  const batteryTextColor =
    !hasBattery || batteryPercentage === null
      ? "text-slate-400"
      : batteryPercentage < 20
      ? "text-red-400"
      : batteryPercentage <= 50
      ? "text-amber-400"
      : "text-emerald-400";

  const batteryBarColor =
    !hasBattery || batteryPercentage === null
      ? "bg-slate-600"
      : batteryPercentage < 20
      ? "bg-red-500"
      : batteryPercentage <= 50
      ? "bg-amber-400"
      : "bg-emerald-400";

  // ==========================================
  // DOSE LEVEL
  // ==========================================

  const dosePercentage =
    device && device.total_doses > 0
      ? Math.max(
          0,
          Math.min(
            100,
            (device.remaining_doses /
              device.total_doses) * 100
          )
        )
      : 0;

  const lowDose =
    device !== null &&
    device.remaining_doses <= 20;

  // ==========================================
  // PROTOTYPE REVIEW INDICATORS
  // ==========================================

  const hasPatternAlert =
    smartAnalysis.patternAlerts.some(
      (alert) => alert.type === "attention"
    );

  const needsReview =
    todayUsage >= 4 ||
    lowDose ||
    hasPatternAlert;

  // ==========================================
  // LOADING SCREEN
  // ==========================================

  if (loading) {

    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">

        <div className="text-center">

          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-700 border-t-cyan-400" />

          <p className="mt-4 text-sm text-slate-400">
            Loading patient data...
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

        {message ? (

          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6">

            <p className="font-semibold text-red-400">
              {message}
            </p>

            <button
              onClick={() =>
                router.push("/doctor/dashboard")
              }
              className="mt-4 text-sm font-medium text-cyan-400"
            >
              Return to Doctor Dashboard
            </button>

          </div>

        ) : (

          <>

            {/* PATIENT HEADER */}

            <section className="flex flex-col justify-between gap-5 md:flex-row md:items-end">

              <div>

                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-400">
                  Patient Monitoring
                </p>

                <h1 className="mt-2 text-3xl font-bold md:text-4xl">
                  {patient?.full_name || "Patient"}
                </h1>

                <p className="mt-3 text-slate-400">
                  Smart inhaler monitoring and
                  personalised activity analysis.
                </p>

              </div>

              <div className="flex flex-wrap items-center gap-3">

                {device && (

                  <span
                    className={`rounded-full px-4 py-2 text-sm font-semibold ${
                      needsReview
                        ? "bg-amber-500/10 text-amber-400"
                        : "bg-cyan-500/10 text-cyan-400"
                    }`}
                  >
                    {needsReview
                      ? "Needs Review"
                      : "No Review Flags"}
                  </span>

                )}

                <button
                  onClick={() =>
                    setRefreshKey((value) => value + 1)
                  }
                  className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 transition hover:border-cyan-400"
                >
                  Refresh
                </button>

              </div>

            </section>

            {!device ? (

              <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center">

                <h2 className="text-xl font-semibold">
                  No smart inhaler assigned
                </h2>

                <p className="mt-2 text-slate-400">
                  This patient currently has no
                  SIMS-Cloud device.
                </p>

              </section>

            ) : (

              <>

                {/* SUMMARY CARDS */}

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
                  />

                  <SummaryCard
                    title="Last Usage"
                    value={
                      lastUsage?.used_at
                        ? formatTime(lastUsage.used_at)
                        : "--"
                    }
                    subtitle={
                      lastUsage?.used_at
                        ? formatDate(lastUsage.used_at)
                        : "No dated record"
                    }
                  />

                  <SummaryCard
                    title="Total Usage"
                    value={totalUsage?.toString() ?? "--"}
                    subtitle="recorded activations"
                  />

                </section>

                {/* LOW BATTERY ALERT */}

                {lowBattery && (

                  <section className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/5 p-5">

                    <h3 className="font-semibold text-red-400">
                      Low Battery Alert
                    </h3>

                    <p className="mt-2 text-sm text-slate-300">
                      The last recorded device battery
                      level was {batteryPercentage}%.
                    </p>

                    <p className="mt-2 text-xs text-slate-400">
                      Last updated:{" "}
                      {device.battery_updated_at
                        ? formatDateTime(
                            device.battery_updated_at
                          )
                        : "Unknown"}
                    </p>

                  </section>

                )}

                {/* DEVICE AND CHART */}

                <section className="mt-8 grid gap-6 lg:grid-cols-3">

                  {/* CONNECTED DEVICE */}

                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">

                    <div className="flex items-center justify-between gap-3">

                      <p className="text-sm text-slate-400">
                        Connected Device
                      </p>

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

                    <h2 className="mt-2 text-xl font-bold">
                      {device.device_name ||
                        "SIMS Smart Inhaler"}
                    </h2>

                    <div className="mt-6 space-y-4">

                      <InfoRow
                        label="Device ID"
                        value={device.device_code}
                      />

                      <InfoRow
                        label="Total Capacity"
                        value={`${device.total_doses} doses`}
                      />

                      <InfoRow
                        label="Remaining"
                        value={`${device.remaining_doses} doses`}
                      />

                      <InfoRow
                        label="Last Sync"
                        value={
                          device.last_sync
                            ? formatDateTime(
                                device.last_sync
                              )
                            : "No sync"
                        }
                      />

                    </div>

                    {/* BATTERY MONITORING */}

                    <div className="mt-6 rounded-xl border border-slate-700 bg-slate-950/60 p-4">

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
                              width="2"
                              height="6"
                              rx="1"
                              fill="currentColor"
                            />

                            {hasBattery && (

                              <rect
                                x="3"
                                y="3"
                                width={
                                  ((batteryPercentage ?? 0)
                                    / 100) * 19
                                }
                                height="10"
                                rx="1"
                                fill="currentColor"
                              />

                            )}

                          </svg>

                          <span className="text-sm text-slate-300">
                            Battery Level
                          </span>

                        </div>

                        <span
                          className={`text-lg font-bold ${batteryTextColor}`}
                        >
                         {hasBattery
  ? `${batteryPercentage}%`
  : "--"}
                        </span>

                      </div>

                      {hasBattery && (

                        <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-800">

                          <div
                            className={`h-full rounded-full transition-all duration-500 ${batteryBarColor}`}
                            style={{
                              width: `${batteryPercentage}%`,
                            }}
                          />

                        </div>

                      )}

                      <p
                        className={`mt-3 text-sm font-semibold ${batteryTextColor}`}
                      >
                        {batteryStatus}
                      </p>

                      <p className="mt-2 text-xs text-slate-400">
                        Last updated:{" "}
                        {device.battery_updated_at
                          ? formatDateTime(
                              device.battery_updated_at
                            )
                          : "No battery reading"}
                      </p>

                    </div>

                    {/* DOSE LEVEL */}

                    <div className="mt-6">

                      <div className="flex justify-between text-sm">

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
                          className={`h-full rounded-full ${
                            lowDose
                              ? "bg-amber-400"
                              : "bg-cyan-400"
                          }`}
                          style={{
                            width: `${dosePercentage}%`,
                          }}
                        />

                      </div>

                    </div>

                  </div>

                  {/* WEEKLY CHART */}

                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-2">

                    <p className="text-sm text-slate-400">
                      Usage Analytics
                    </p>

                    <h2 className="mt-2 text-xl font-semibold">
                      7-Day Usage Trend
                    </h2>

                    <div className="mt-10 flex h-64 items-end justify-between gap-2 sm:gap-4">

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

                    <div className="mt-8 grid grid-cols-2 gap-4">

                      <SummaryCard
                        title="Weekly Activations"
                        value={smartAnalysis.last7Days.toString()}
                        subtitle="Last 7 days"
                      />

                      <SummaryCard
                        title="Previous Week"
                        value={smartAnalysis.previous7Days.toString()}
                        subtitle="Previous 7 days"
                      />

                    </div>

                  </div>

                </section>

                {/* REVIEW ALERT */}

                {(todayUsage >= 4 || lowDose) && (

                  <section className="mt-8 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-5">

                    <p className="font-semibold text-amber-300">
                      Usage Review
                    </p>

                    {todayUsage >= 4 && (

                      <p className="mt-2 text-sm text-slate-300">
                        {todayUsage} activations recorded
                        today. The prototype review
                        threshold is 4 activations.
                      </p>

                    )}

                    {lowDose && (

                      <p className="mt-2 text-sm text-slate-300">
                        The estimated remaining dose
                        count is {device.remaining_doses}.
                      </p>

                    )}

                  </section>

                )}

                {/* DOCTOR SMART INSIGHTS */}

                <section className="mt-8 rounded-2xl border border-cyan-500/20 bg-slate-900 p-6">

                  <div className="flex flex-wrap items-center justify-between gap-4">

                    <div>

                      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
                        SIMS-CLOUD ANALYTICS
                      </p>

                      <h2 className="mt-2 text-2xl font-bold">
                        Doctor Smart Insights
                      </h2>

                      <p className="mt-2 text-sm text-slate-400">
                        Automated analysis of this
                        patient's recorded inhaler activity.
                      </p>

                    </div>

                    <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-400">
                      Pattern Analysis
                    </span>

                  </div>

                  {/* INSIGHT CARDS */}

                  <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

                    <SummaryCard
                      title="Weekly Trend"
                      value={
                        smartAnalysis.percentageChange === null
                          ? "--"
                          : `${
                              smartAnalysis.percentageChange > 0
                                ? "+"
                                : ""
                            }${smartAnalysis.percentageChange}%`
                      }
                      subtitle={smartAnalysis.trend}
                    />

                    <SummaryCard
                      title="Daily Average"
                      value={smartAnalysis.dailyAverage.toFixed(2)}
                      subtitle="Activations per day · 7 days"
                    />

                    <SummaryCard
                      title="Night-time Usage"
                      value={smartAnalysis.nightUsage.toString()}
                      subtitle="10 PM – 6 AM · Last 7 days"
                    />

                    <SummaryCard
                      title="30-Day Usage"
                      value={smartAnalysis.last30Days.toString()}
                      subtitle="Recorded activations"
                    />

                  </div>

                  {/* PATTERN DETECTION */}
{/* PATIENT-SPECIFIC ANOMALY ANALYSIS */}
<section className="mt-8 rounded-2xl border border-cyan-500/20 bg-slate-950/50 p-6">

  {/* HEADER */}
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
        Adaptive Analytics
      </p>

      <h3 className="mt-2 text-xl font-semibold text-white">
        Patient-Specific Anomaly Analysis
      </h3>

      <p className="mt-2 text-sm text-slate-400">
        Personalised statistical analysis based on
        the patient's recorded inhaler activity.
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
        Patient Baseline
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
        Patient Baseline Progress
      </p>

      <span className="font-bold text-cyan-400">
        {smartAnalysis.personalAnalysis.baselineProgress}%
      </span>
    </div>

    <div
      role="progressbar"
      aria-label="Patient baseline progress"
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

  {/* ANOMALY DETECTION STATUS */}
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
          Patient Activity Status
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
            ? "Insufficient recorded activity to establish this patient's personal baseline."
            : smartAnalysis.personalAnalysis.anomalyDetected
            ? `The patient recorded ${smartAnalysis.todayCount} activations today, reaching or exceeding the personalised threshold of ${smartAnalysis.personalAnalysis.adaptiveThreshold}. Review the recorded activity and device history.`
            : "Today's recorded activity remains below the personalised detection threshold."}
        </p>
      </div>

    </div>
  </div>

  {/* NIGHT PATTERN ANALYSIS */}
  <div className="mt-5 rounded-xl border border-violet-500/20 bg-violet-500/5 p-5">

    <div className="flex flex-wrap items-center justify-between gap-3">

      <div className="flex items-center gap-3">
        <span className="text-2xl text-violet-400">
          ☾
        </span>

        <h4 className="font-semibold text-violet-400">
          Night-time Pattern Analysis
        </h4>
      </div>

      {smartAnalysis.personalAnalysis.nightPatternChanged && (
        <span className="rounded-full bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
          Change Detected
        </span>
      )}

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
          Patient's Usual Weekly Pattern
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
        ? "Additional historical activity is required for night-time pattern comparison."
        : smartAnalysis.personalAnalysis.nightPatternChanged
        ? "An increase in the frequency of recorded night-time activity has been detected."
        : "No unusual increase in night-time activity frequency detected."}
    </p>

  </div>

  {/* ANALYSIS METHOD */}
  <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900 p-5">

    <h4 className="font-semibold text-slate-300">
      Analysis Method
    </h4>

    <div className="mt-4 grid gap-4 sm:grid-cols-2">

      <div>
        <p className="text-xs text-slate-500">
          Detection Method
        </p>

        <p className="mt-1 text-sm font-medium text-cyan-400">
          Median & MAD
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-500">
          Median Absolute Deviation
        </p>

        <p className="mt-1 text-sm font-medium text-cyan-400">
          {smartAnalysis.personalAnalysis.medianDeviation ?? "--"}
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-500">
          Historical Window
        </p>

        <p className="mt-1 text-sm font-medium text-white">
          Previous 28 days
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-500">
          Minimum Baseline Requirement
        </p>

        <p className="mt-1 text-sm font-medium text-white">
          7 active days
        </p>
      </div>

    </div>
  </div>

  {/* DISCLAIMER */}
  <p className="mt-5 text-xs leading-5 text-slate-500">
    Statistical anomaly detection is based on recorded
    device activations. Missing records and device
    connectivity may affect results. These experimental
    thresholds have not been clinically validated and
    must not be interpreted as prescribed dosage limits
    or a medical diagnosis.
  </p>

</section>
{/* DOCTOR AI PATTERN INTELLIGENCE */}
<section className="mt-8 rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-950/30 to-slate-950 p-6">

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
        Machine learning analysis of this patient's
        recorded inhaler activity.
      </p>
    </div>

    <span className="rounded-full border border-violet-500/20 bg-violet-500/10 px-4 py-2 text-xs font-semibold text-violet-400">
      Isolation Forest
    </span>
  </div>

  {/* AI ANALYSIS CARDS */}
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

    {/* ML THRESHOLD */}
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5">
      <p className="text-sm text-slate-400">
        ML Threshold
      </p>

      <p className="mt-3 text-3xl font-bold text-amber-400">
        0.620
      </p>

      <p className="mt-2 text-xs text-slate-500">
        Experimental detection threshold
      </p>
    </div>

    {/* ISOLATION TREES */}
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

  </div>

  {/* TRAINING PROGRESS */}
  <div className="mt-6 rounded-xl border border-slate-800 bg-slate-900/70 p-5">

    <div className="flex items-center justify-between gap-3">
      <p className="font-semibold text-white">
        Patient ML Training Data Progress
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
      aria-label="Patient ML training data progress"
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
        ? "Minimum training data quantity reached. Sufficient pattern variety is also required."
        : `${smartAnalysis.mlAnalysis.n} of 14 required historical days available.`}
    </p>

  </div>

  {/* AI DETECTION STATUS */}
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
            ? "Additional recorded activity is required to establish this patient's machine learning baseline."

            : smartAnalysis.mlAnalysis.status ===
              "Unusual pattern"
            ? "The model has flagged an unusual combination of activity characteristics. Review the patient's recorded activation history and device data."

            : smartAnalysis.mlAnalysis.status ===
              "Insufficient pattern variety"
            ? "The available historical records have insufficient variation for this model."

            : smartAnalysis.mlAnalysis.status ===
              "No activity today"
            ? "No activations have been recorded today for analysis."

            : "The model has not flagged an unusual activity pattern today."}
        </p>

      </div>

    </div>

  </div>

  {/* MODEL INFORMATION */}
  <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/60 p-5">

    <h4 className="font-semibold text-white">
      Machine Learning Model Information
    </h4>

    <div className="mt-4 grid gap-5 sm:grid-cols-2">

      <div>
        <p className="text-xs text-slate-500">
          Algorithm
        </p>
        <p className="mt-1 text-sm font-semibold text-violet-400">
          Isolation Forest
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-500">
          Learning Method
        </p>
        <p className="mt-1 text-sm font-semibold text-cyan-400">
          Unsupervised Machine Learning
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-500">
          Historical Window
        </p>
        <p className="mt-1 text-sm text-white">
          Previous 28 days
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-500">
          Minimum Training Requirement
        </p>
        <p className="mt-1 text-sm text-white">
          14 eligible days and 3 distinct patterns
        </p>
      </div>

    </div>

    {/* BEHAVIOURAL FEATURES */}
    <div className="mt-5 flex flex-wrap gap-2">

      <span className="rounded-full bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-400">
        Daily Frequency
      </span>

      <span className="rounded-full bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-400">
        Night-time Activity
      </span>

      <span className="rounded-full bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-400">
        Rapid Activations
      </span>

    </div>

  </div>

  {/* DISCLAIMER */}
  <p className="mt-5 text-xs leading-5 text-slate-500">
    This experimental machine learning model identifies
    unusual recorded activity patterns. Anomaly scores
    do not represent disease severity, medical risk or
    the probability of an asthma attack. Results require
    professional interpretation and may be affected by
    incomplete device records.
  </p>

</section>
                  <div className="mt-8">

                    <h3 className="text-lg font-semibold">
                      Usage Pattern Detection
                    </h3>

                    <div className="mt-4 space-y-3">

                      {smartAnalysis.patternAlerts.length === 0 ? (

                        <div className="rounded-xl border border-slate-700 bg-slate-950/50 p-5">

                          <p className="font-semibold text-slate-300">
                            No Pattern Changes Flagged
                          </p>

                          <p className="mt-2 text-sm text-slate-400">
                            No changes matched the current
                            detection rules.
                          </p>

                        </div>

                      ) : (

                        smartAnalysis.patternAlerts.map(
                          (alert) => (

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
                                  {alert.type === "attention"
                                    ? "!"
                                    : "i"}
                                </div>

                                <div>

                                  <p
                                    className={`font-semibold ${
                                      alert.type === "attention"
                                        ? "text-amber-300"
                                        : "text-blue-300"
                                    }`}
                                  >
                                    {alert.title === "Building Your Usage Baseline"
                                      ? "Building Patient Usage Baseline"
                                      : alert.title}
                                  </p>

                                  <p className="mt-2 text-sm leading-6 text-slate-300">
                                    {alert.message
                                      .replace(
                                        "Your previous",
                                        "The patient's previous"
                                      )
                                      .replace(
                                        /^1 activations were/,
                                        "1 activation was"
                                      )}
                                  </p>

                                </div>

                              </div>

                            </div>

                          )
                        )

                      )}

                    </div>

                  </div>

                  {/* AUTOMATIC SUMMARY */}

                  <div className="mt-6 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-5">

                    <div className="flex items-center gap-3">

                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-xl text-cyan-400">
                        ✦
                      </div>

                      <div>

                        <h3 className="font-semibold text-cyan-300">
                          Patient Activity Summary
                        </h3>

                        <p className="text-xs text-slate-400">
                          Based on recorded activity
                        </p>

                      </div>

                    </div>

                    <div className="mt-5 space-y-4">

                      {smartAnalysis.insights.map(
                        (insight, index) => (

                          <div
                            key={index}
                            className="flex items-start gap-3"
                          >

                            <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-cyan-400" />

                            <p className="text-sm leading-6 text-slate-300">
                              {insight
                                .replace(
                                  /^1 night-time activations/,
                                  "1 night-time activation"
                                )
                                .replace(
                                  /^1 activations/,
                                  "1 activation"
                                )}
                            </p>

                          </div>

                        )
                      )}

                    </div>

                  </div>

                  <p className="mt-5 text-xs leading-5 text-slate-400">
                    Analysis includes today and uses
                    Malaysia time. Records without valid
                    timestamps are excluded from time-based
                    analysis. Detection rules are experimental
                    and require professional interpretation.
                  </p>

                </section>

                {/* USAGE HISTORY */}

                <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

                  <div className="flex flex-wrap items-center justify-between gap-4">

                    <div>

                      <p className="text-sm text-slate-400">
                        Patient Activity
                      </p>

                      <h2 className="mt-1 text-xl font-semibold">
                        Inhaler Usage History
                      </h2>

                      <p className="mt-2 text-xs text-slate-400">
                        Up to 100 recent records
                      </p>

                    </div>

                    <button
                      onClick={() =>
                        setRefreshKey((value) => value + 1)
                      }
                      className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 transition hover:border-cyan-500 hover:text-cyan-400"
                    >
                      Refresh
                    </button>

                  </div>

                  <div className="mt-6 overflow-x-auto">

                    <table className="w-full min-w-[750px] text-left">

                      <thead>

                        <tr className="border-b border-slate-800 text-sm text-slate-400">

                          <th className="pb-4 font-medium">
                            Date
                          </th>

                          <th className="pb-4 font-medium">
                            Time
                          </th>

                          <th className="pb-4 font-medium">
                            Sensor Value
                          </th>

                          <th className="pb-4 font-medium">
                            Event
                          </th>

                          <th className="pb-4 font-medium">
                            Remaining
                          </th>

                        </tr>

                      </thead>

                      <tbody className="text-sm">

                        {usage.length === 0 ? (

                          <tr>

                            <td
                              colSpan={5}
                              className="py-10 text-center text-slate-400"
                            >
                              No inhaler usage records available.
                            </td>

                          </tr>

                        ) : (

                          usage.map((item) => (

                            <tr
                              key={item.id}
                              className="border-b border-slate-800/70"
                            >

                              <td className="py-4 text-slate-300">
                                {formatDate(item.used_at)}
                              </td>

                              <td className="py-4 text-white">
                                {formatTime(item.used_at)}
                              </td>

                              <td className="py-4 text-slate-300">
                                {item.sensor_value ?? "-"}
                              </td>

                              <td className="py-4">

                                <span className="rounded-full bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-400">

                                  {item.activation_detected
                                    ? "Activation"
                                    : "Sensor Reading"}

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

                <section className="mt-6 rounded-2xl border border-amber-500/20 bg-amber-500/5 px-5 py-4">

                  <p className="text-sm leading-6 text-amber-200">
                    SIMS-Cloud provides device activity
                    monitoring to support healthcare review.
                    Recorded activations do not confirm actual
                    inhalation. Automated indicators are not
                    medical diagnoses or treatment recommendations.
                  </p>

                </section>

              </>

            )}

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
}: {
  title: string;
  value: string;
  subtitle: string;
}) {

  return (

    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">

      <p className="text-sm text-slate-400">
        {title}
      </p>

      <p className="mt-3 break-words text-2xl font-bold text-cyan-400">
        {value}
      </p>

      <p className="mt-2 text-xs text-slate-400">
        {subtitle}
      </p>

    </div>

  );
}

// ==========================================
// INFORMATION ROW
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
// WEEKLY USAGE BAR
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
      ? 0
      : Math.max(
          3,
          Math.round((value / max) * 100)
        );

  return (

    <div className="flex min-w-0 flex-1 flex-col items-center justify-end">

      <span className="mb-2 text-xs font-semibold text-cyan-400">
        {value}
      </span>

      <div className="flex h-40 w-full items-end justify-center border-b border-slate-700">

        <div
          className="w-full max-w-10 rounded-t-lg bg-cyan-500 transition-all duration-500"
          style={{
            height: `${height}%`,
          }}
        />

      </div>

      <span className="mt-3 text-xs font-medium text-slate-400">
        {day}
      </span>

      <span className="mt-1 hidden text-[10px] text-slate-500 sm:block">
        {date}
      </span>

    </div>

  );
}

// ==========================================
// MALAYSIA DATE AND TIME
// ==========================================

function formatTime(dateString: string | null) {

  if (!dateString || Number.isNaN(Date.parse(dateString))) {
    return "Unknown";
  }

  return new Date(dateString).toLocaleTimeString(
    "en-MY",
    {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Kuala_Lumpur",
    }
  );
}

function formatDate(dateString: string | null) {

  if (!dateString || Number.isNaN(Date.parse(dateString))) {
    return "Unknown";
  }

  return new Date(dateString).toLocaleDateString(
    "en-MY",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kuala_Lumpur",
    }
  );
}

function formatDateTime(dateString: string | null) {

  if (!dateString || Number.isNaN(Date.parse(dateString))) {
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