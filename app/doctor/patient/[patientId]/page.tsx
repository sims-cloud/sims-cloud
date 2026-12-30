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

const DAY = 86400000;
const OFFSET = 8 * 60 * 60 * 1000;

const TIME_ZONE = "Asia/Kuala_Lumpur";

// ==========================================
// LOAD 30 DAYS OF USAGE
// ==========================================

async function loadAnalysisData(
  patientId: string,
  deviceId: string,
  now: number
): Promise<UsageRecord[]> {

  const startTime =
    Math.floor((now + OFFSET) / DAY) * DAY
    - OFFSET
    - 29 * DAY;

  const records: UsageRecord[] = [];

  let lastId: number | null = null;

  while (true) {

    let query = supabase
      .from("inhaler_usage")
      .select("id, activation_detected, used_at")
      .eq("patient_id", patientId)
      .eq("device_id", deviceId)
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
      throw new Error("Invalid record ID");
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

  const [showAll, setShowAll] =
    useState(false);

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
    (currentTime + OFFSET) / DAY
  );

  // ==========================================
  // LOAD PATIENT DATA
  // ==========================================

  useEffect(() => {

    if (!patientId) return;

    let active = true;
    let busy = false;
    let queued = false;

    let selectedDeviceId: string | null = null;

    let channel:
      ReturnType<typeof supabase.channel>
      | null = null;

    // ========================================
    // LOAD USAGE HISTORY
    // ========================================

    async function loadActivity(
      deviceId: string
    ) {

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
            "Unable to load the patient's usage."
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

    // ========================================
    // CHECK ACCOUNT
    // ========================================

    async function setupPatient() {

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
          .select("id, full_name, role")
          .eq("id", user.id)
          .single();

        if (!active) return;

        if (doctorError || !doctorProfile) {
          setMessage(
            "Unable to verify your account."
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

        // ====================================
        // VERIFY ASSIGNED PATIENT
        // ====================================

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
          setMessage(
            "Unable to verify patient access."
          );
          return;
        }

        if (!assignment) {
          setMessage(
            "This patient is not assigned to you."
          );
          return;
        }

        // ====================================
        // PATIENT INFORMATION
        // ====================================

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

        // ====================================
        // DEVICE INFORMATION
        // ====================================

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
          setMessage(
            "Unable to load the patient's device."
          );
          return;
        }

        setDevice(deviceData || null);

        if (!deviceData) return;

        selectedDeviceId = deviceData.id;

        await loadActivity(deviceData.id);

        if (!active) return;

        // ====================================
        // SUPABASE REALTIME
        // ====================================

        channel = supabase
          .channel(
            `doctor-patient-${patientId}`
          )

          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "inhaler_usage",
              filter:
                `patient_id=eq.${patientId}`,
            },

            (payload) => {

              if (
                active &&
                payload.new.device_id ===
                  deviceData.id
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
              filter:
                `patient_id=eq.${patientId}`,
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
              filter:
                `patient_id=eq.${patientId}`,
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
            "Unable to load patient data."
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

    window.addEventListener(
      "focus",
      handleFocus
    );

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

  }, [
    patientId,
    router,
    refreshKey,
    analysisDay,
  ]);

  // ==========================================
  // AI USAGE ANALYSIS
  // ==========================================

  const smartAnalysis = useMemo(() => {

    return analyzeInhalerUsage(
      analysisData,
      analysisTime
    );

  }, [analysisData, analysisTime]);

  const todayUsage =
    smartAnalysis.todayCount;

  const personal =
    smartAnalysis.personalAnalysis;

  const ai =
    smartAnalysis.mlAnalysis;

  // ==========================================
  // LAST RECORDED PRESS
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
  // WEEKLY COMPARISON
  // ==========================================

  const currentWeek =
    smartAnalysis.last7Days;

  const previousWeek =
    smartAnalysis.previous7Days;

  const difference =
    currentWeek - previousWeek;

  const weeklySummary =
    currentWeek === 0 && previousWeek === 0
      ? "No presses"
      : difference === 0
      ? "No change"
      : difference > 0
      ? `↑ ${difference} more ${
          difference === 1 ? "press" : "presses"
        }`
      : `↓ ${Math.abs(difference)} fewer ${
          Math.abs(difference) === 1
            ? "press"
            : "presses"
        }`;

  // ==========================================
  // WEEKLY GRAPH
  // ==========================================

  const weeklyData = useMemo(() => {

    const result = [];

    for (let i = 6; i >= 0; i--) {

      const date = new Date(
        analysisTime - i * DAY
      );

      result.push({

        day: date.toLocaleDateString("en-MY", {
          weekday: "short",
          timeZone: TIME_ZONE,
        }),

        date: date.toLocaleDateString("en-MY", {
          day: "2-digit",
          month: "short",
          timeZone: TIME_ZONE,
        }),

        count:
          smartAnalysis.dailyCounts[i] ?? 0,

      });

    }

    return result;

  }, [smartAnalysis, analysisTime]);

  const maxUsage = Math.max(
    ...weeklyData.map((item) => item.count),
    1
  );

  // ==========================================
  // DEVICE STATUS
  // ==========================================

  const lastSyncTime =
    device?.last_sync
      ? Date.parse(device.last_sync)
      : NaN;

  const syncAge =
    currentTime - lastSyncTime;

  const isDeviceOnline =
    Number.isFinite(syncAge) &&
    syncAge >= -2000 &&
    syncAge <= 8000;

  // ==========================================
  // BATTERY
  // ==========================================

  const battery =
    device?.battery_percentage ?? null;

  const hasBattery =
    battery !== null &&
    Number.isFinite(battery) &&
    battery >= 0 &&
    battery <= 100;

  const lowBattery =
    hasBattery &&
    battery !== null &&
    battery < 20;

  // ==========================================
  // DOSES
  // ==========================================

  const dosePercentage =
    device && device.total_doses > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              (device.remaining_doses /
                device.total_doses) * 100
            )
          )
        )
      : 0;

  const lowDose =
    device !== null &&
    device.remaining_doses <= 20;

  // ==========================================
  // PRESSES CLOSE TOGETHER
  // ==========================================

  const closePresses = useMemo(() => {

    const today = Math.floor(
      (analysisTime + OFFSET) / DAY
    );

    const seen = new Set<number>();

    const times: number[] = [];

    for (const item of analysisData) {

      if (
        !item.activation_detected ||
        !item.used_at ||
        seen.has(item.id)
      ) continue;

      const time = Date.parse(item.used_at);

      if (
        !Number.isFinite(time) ||
        time > analysisTime
      ) continue;

      if (
        Math.floor((time + OFFSET) / DAY)
        !== today
      ) continue;

      seen.add(item.id);

      times.push(time);

    }

    times.sort((a, b) => a - b);

    let count = 0;

    for (let i = 1; i < times.length; i++) {

      if (
        times[i] - times[i - 1]
        <= 15 * 60 * 1000
      ) {
        count++;
      }

    }

    return count;

  }, [analysisData, analysisTime]);

  // ==========================================
  // SIMPLE AI STATUS
  // ==========================================

  const unusualAI =
    ai.status === "Unusual pattern";

  const higherThanUsual =
    personal.anomalyDetected;

  const attentionAlerts =
    smartAnalysis.patternAlerts.filter(
      (alert) =>
        alert.type === "attention" &&
        !/night|nocturnal/i.test(
          alert.title + " " + alert.message
        )
    );

  const needsReview =
    unusualAI ||
    higherThanUsual ||
    attentionAlerts.length > 0 ||
    todayUsage >= 4 ||
    lowDose ||
    lowBattery;

  const aiStatus =
    todayUsage === 0
      ? "No Presses Recorded Today"
      : unusualAI
      ? "Unusual Pattern Detected"
      : ai.score === null
      ? "AI is Learning"
      : "No Unusual Pattern Detected";

  const aiDescription =
    todayUsage === 0
      ? "No inhaler presses have been recorded today."
      : unusualAI
      ? "The number of presses or the time between them differs from previous records."
      : ai.score === null
      ? "More records are needed to understand the patient's usual pattern."
      : "AI has not flagged an unusual pattern in today's recorded presses.";

  const aiColour =
    todayUsage === 0
      ? "border-slate-700 bg-slate-950/50"
      : unusualAI
      ? "border-amber-500/30 bg-amber-500/10"
      : ai.score === null
      ? "border-blue-500/30 bg-blue-500/10"
      : "border-emerald-500/30 bg-emerald-500/10";

  const aiText =
    todayUsage === 0
      ? "text-slate-300"
      : unusualAI
      ? "text-amber-400"
      : ai.score === null
      ? "text-blue-400"
      : "text-emerald-400";

  // ==========================================
  // LOADING
  // ==========================================

  if (loading) {

    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">

        <div className="text-center">

          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-700 border-t-cyan-400" />

          <p className="mt-4 text-sm text-slate-400">
            Loading patient information...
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

        {message ? (

          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6">

            <p className="text-red-400">
              {message}
            </p>

            <button
              onClick={() =>
                setRefreshKey((v) => v + 1)
              }
              className="mt-4 text-sm text-cyan-400"
            >
              Try Again
            </button>

            <button
              onClick={() =>
                router.push("/doctor/dashboard")
              }
              className="ml-5 text-sm text-cyan-400"
            >
              Back to Dashboard
            </button>

          </div>

        ) : (

          <>

            {/* PATIENT HEADER */}

            <section className="flex flex-wrap items-center justify-between gap-5">

              <div>

                <button
                  onClick={() =>
                    router.push("/doctor/patients")
                  }
                  className="mb-4 text-sm text-cyan-400"
                >
                  ← Back to Patients
                </button>

                <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
                  Patient Overview
                </p>

                <h1 className="mt-2 text-3xl font-bold md:text-4xl">
                  {patient?.full_name || "Patient"}
                </h1>

              </div>

              <div className="flex items-center gap-3">

                {device && (

                  <span
                    className={`rounded-full px-4 py-2 text-xs font-semibold ${
                      needsReview
                        ? "bg-amber-500/10 text-amber-400"
                        : "bg-cyan-500/10 text-cyan-400"
                    }`}
                  >
                    {needsReview
                      ? "Needs Attention"
                      : "No Current Alerts"}
                  </span>

                )}

                <button
                  onClick={() =>
                    setRefreshKey((v) => v + 1)
                  }
                  className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-cyan-400"
                >
                  Refresh
                </button>

              </div>

            </section>

            {!device ? (

              <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center">

                <h2 className="text-xl font-semibold">
                  No Inhaler Connected
                </h2>

                <p className="mt-2 text-slate-400">
                  No device has been linked to
                  this patient yet.
                </p>

              </section>

            ) : (

              <>

                {/* OVERVIEW CARDS */}

                <section className="mt-8 grid grid-cols-2 gap-4 xl:grid-cols-4">

                  <SummaryCard
                    title="Today's Use"
                    value={todayUsage.toString()}
                    subtitle="Recorded presses"
                  />

                  <SummaryCard
                    title="Doses Left"
                    value={device.remaining_doses.toString()}
                    subtitle={`Estimated out of ${device.total_doses}`}
                    warning={lowDose}
                  />

                  <SummaryCard
                    title="Last Press"
                    value={
                      lastUsage?.used_at
                        ? formatTime(lastUsage.used_at)
                        : "--"
                    }
                    subtitle={
                      lastUsage?.used_at
                        ? formatDate(lastUsage.used_at)
                        : "No recent record"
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

                {/* DEVICE ALERTS */}

                {lowBattery && (

                  <div className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-4">

                    <p className="font-semibold text-red-400">
                      Low Battery
                    </p>

                    <p className="mt-1 text-sm text-slate-300">
                      Last battery reading was{" "}
                      {battery}%.
                    </p>

                  </div>

                )}

                {lowDose && (

                  <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">

                    <p className="font-semibold text-amber-400">
                      Low Doses
                    </p>

                    <p className="mt-1 text-sm text-slate-300">
                      An estimated{" "}
                      {device.remaining_doses} doses
                      remain.
                    </p>

                  </div>

                )}

                {/* AI USAGE CHECK */}

                <section className="mt-8 rounded-2xl border border-violet-500/30 bg-slate-900 p-6">

                  <div className="flex items-center gap-4">

                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-2xl text-violet-400">
                      ✦
                    </div>

                    <div>

                      <h2 className="text-2xl font-bold">
                        AI Usage Check
                      </h2>

                      <p className="mt-1 text-sm text-slate-400">
                        Checks for changes in the
                        patient's usual inhaler use.
                      </p>

                    </div>

                  </div>

                  {/* AI RESULT */}

                  <div
                    className={`mt-6 rounded-xl border p-5 ${aiColour}`}
                  >

                    <div className="flex items-start gap-4">

                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-950/50 text-xl font-bold ${aiText}`}
                      >
                        {todayUsage === 0
                          ? "○"
                          : unusualAI
                          ? "!"
                          : ai.score === null
                          ? "i"
                          : "✓"}
                      </div>

                      <div>

                        <p className="text-xs uppercase tracking-widest text-slate-400">
                          AI Result
                        </p>

                        <h3
                          className={`mt-1 text-lg font-bold ${aiText}`}
                        >
                          {aiStatus}
                        </h3>

                        <p className="mt-2 text-sm leading-6 text-slate-300">
                          {aiDescription}
                        </p>

                      </div>

                    </div>

                  </div>

                  {/* SIMPLE AI INFORMATION */}

                  <div className="mt-5 grid gap-4 sm:grid-cols-3">

                    <InfoCard
                      title="Usual Daily Use"
                      value={
                        personal.personalBaseline
                          !== null
                          ? personal.personalBaseline.toString()
                          : "--"
                      }
                      description="Typical presses on days with recorded use"
                    />

                    <InfoCard
                      title="Today's Use"
                      value={todayUsage.toString()}
                      description="Recorded presses today"
                    />

                    <InfoCard
                      title="Presses Close Together"
                      value={closePresses.toString()}
                      description="Pairs of consecutive presses within 15 minutes today"
                    />

                  </div>

                  {/* VIEW MORE */}

                  <details className="mt-5 rounded-xl border border-slate-700 bg-slate-950/50">

                    <summary className="cursor-pointer p-5 text-sm font-semibold text-cyan-400">
                      View More
                    </summary>

                    <div className="space-y-4 px-5 pb-5">

                      <InfoRow
                        label="Average Presses Per Day"
                        value={
                          smartAnalysis.dailyAverage.toFixed(2)
                        }
                      />

                      <InfoRow
                        label="Presses in 30 Days"
                        value={
                          smartAnalysis.last30Days.toString()
                        }
                      />

                      <InfoRow
                        label="Days with Recorded Use"
                        value={`${personal.activeDays} of the previous 28 days`}
                      />

                      <InfoRow
                        label="Total Recorded Presses"
                        value={
                          totalUsage?.toString()
                          ?? "--"
                        }
                      />

                      <div className="rounded-xl bg-slate-900 p-4">

                        <h4 className="font-semibold text-white">
                          How does the AI work?
                        </h4>

                        <p className="mt-2 text-sm leading-6 text-slate-400">
                          AI learns from previous
                          records and checks how often
                          the inhaler is pressed and how
                          close together the presses are.
                        </p>

                        <p className="mt-2 text-sm leading-6 text-slate-400">
                          A change in these patterns may
                          trigger an alert for review.
                        </p>

                      </div>

                    </div>

                  </details>

                </section>

                {/* USAGE ALERTS */}

                {(attentionAlerts.length > 0 ||
                  todayUsage >= 4 ||
                  higherThanUsual) && (

                  <section className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5">

                    <h2 className="text-lg font-bold text-amber-400">
                      Usage Alerts
                    </h2>

                    {todayUsage >= 4 && (

                      <p className="mt-3 text-sm leading-6 text-slate-300">
                        {todayUsage} presses recorded
                        today. This prototype flags
                        4 or more presses for review.
                      </p>

                    )}

                    {higherThanUsual && (

                      <p className="mt-3 text-sm leading-6 text-slate-300">
                        Today's recorded count is
                        higher than the patient's
                        usual daily count.
                      </p>

                    )}

                    {attentionAlerts
                      .filter(
                        (alert) =>
                          alert.title !==
                            "Higher than usual" &&
                          alert.title !==
                            "Unusual Personal Activity"
                      )
                      .map((alert, index) => (

                        <div
                          key={index}
                          className="mt-4 rounded-xl bg-slate-950/50 p-4"
                        >

                          <p className="font-semibold text-amber-300">
                            {alert.title}
                          </p>

                          <p className="mt-2 text-sm leading-6 text-slate-300">
                            {alert.message
                              .replace(
                                "Your previous",
                                "The patient's previous"
                              )
                              .replace(
                                /activations/gi,
                                "presses"
                              )}
                          </p>

                        </div>

                      ))}

                  </section>

                )}

                {/* WEEKLY COMPARISON */}

                <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

                  <h2 className="text-xl font-bold">
                    Weekly Comparison
                  </h2>

                  <p className="mt-2 text-sm text-slate-400">
                    Compare the patient's recorded
                    inhaler use over two weeks.
                  </p>

                  <div className="mt-5 grid gap-4 sm:grid-cols-3">

                    <InfoCard
                      title="Last 7 Days"
                      value={currentWeek.toString()}
                      description="Recorded presses"
                    />

                    <InfoCard
                      title="Previous 7 Days"
                      value={previousWeek.toString()}
                      description="Recorded presses"
                    />

                    <InfoCard
                      title="Weekly Summary"
                      value={weeklySummary}
                      description="Compared with the previous 7 days"
                    />

                  </div>

                </section>

                {/* GRAPH AND DEVICE */}

                <section className="mt-8 grid gap-6 lg:grid-cols-3">

                  {/* GRAPH */}

                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-2">

                    <h2 className="text-xl font-bold">
                      Last 7 Days
                    </h2>

                    <p className="mt-2 text-sm text-slate-400">
                      Number of inhaler presses
                      recorded each day.
                    </p>

                    <div className="mt-8 flex items-end justify-between gap-2 sm:gap-4">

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

                  {/* PATIENT DEVICE */}

                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">

                    <h2 className="text-xl font-bold">
                      Patient's Device
                    </h2>

                    <p className="mt-2 text-sm text-slate-400">
                      {device.device_name ||
                        "SIMS Smart Inhaler"}
                    </p>

                    <div className="mt-5 space-y-4">

                      <InfoRow
                        label="Device ID"
                        value={device.device_code}
                      />

                      <InfoRow
                        label="Last Connected"
                        value={
                          device.last_sync
                            ? formatDateTime(
                                device.last_sync
                              )
                            : "No record"
                        }
                      />

                    </div>

                    {/* BATTERY */}

                    <div className="mt-5">

                      <div className="flex justify-between text-sm">

                        <span className="text-slate-400">
                          Battery Level
                        </span>

                        <span
                          className={
                            !hasBattery
                              ? "text-slate-400"
                              : lowBattery
                              ? "text-red-400"
                              : "text-emerald-400"
                          }
                        >
                          {hasBattery
                            ? `${battery}%`
                            : "Unavailable"}
                        </span>

                      </div>

                      {hasBattery && (

                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">

                          <div
                            className={`h-full rounded-full ${
                              lowBattery
                                ? "bg-red-500"
                                : "bg-emerald-400"
                            }`}
                            style={{
                              width: `${battery}%`,
                            }}
                          />

                        </div>

                      )}

                      <p className="mt-2 text-xs text-slate-400">
                        {device.battery_updated_at
                          ? formatDateTime(
                              device.battery_updated_at
                            )
                          : "No battery reading"}
                      </p>

                    </div>

                    {/* DOSE LEVEL */}

                    <div className="mt-5">

                      <div className="flex justify-between text-sm">

                        <span className="text-slate-400">
                          Doses Left
                        </span>

                        <span
                          className={
                            lowDose
                              ? "text-amber-400"
                              : "text-cyan-400"
                          }
                        >
                          {device.total_doses > 0
                            ? `${dosePercentage}%`
                            : "--"}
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

                      <p className="mt-2 text-xs text-slate-400">
                        Estimated{" "}
                        {device.remaining_doses} of{" "}
                        {device.total_doses} doses left
                      </p>

                    </div>

                  </div>

                </section>

                {/* USAGE HISTORY */}

                <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

                  <div className="flex flex-wrap items-center justify-between gap-4">

                    <div>

                      <h2 className="text-xl font-bold">
                        Usage History
                      </h2>

                      <p className="mt-2 text-sm text-slate-400">
                        Recent records in Malaysia time.
                      </p>

                    </div>

                    {usage.length > 5 && (

                      <button
                        onClick={() =>
                          setShowAll((v) => !v)
                        }
                        className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-4 py-2 text-sm text-cyan-400"
                      >
                        {showAll
                          ? "Show Less"
                          : "View More"}
                      </button>

                    )}

                  </div>

                  <div className="mt-6 overflow-x-auto">

                    <table className="w-full min-w-[550px] text-left">

                      <thead>

                        <tr className="border-b border-slate-700 text-sm text-slate-400">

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
                            Doses Left
                          </th>

                        </tr>

                      </thead>

                      <tbody className="text-sm">

                        {usage.length === 0 ? (

                          <tr>

                            <td
                              colSpan={4}
                              className="py-10 text-center text-slate-400"
                            >
                              No records available.
                            </td>

                          </tr>

                        ) : (

                          usage
                            .slice(0, showAll ? 100 : 5)
                            .map((item) => (

                              <tr
                                key={item.id}
                                className="border-b border-slate-800"
                              >

                                <td className="py-4 text-slate-300">
                                  {formatDate(
                                    item.used_at
                                  )}
                                </td>

                                <td className="py-4 text-white">
                                  {formatTime(
                                    item.used_at
                                  )}
                                </td>

                                <td className="py-4">

                                  <span className="rounded-full bg-cyan-500/10 px-3 py-1 text-xs text-cyan-400">

                                    {item.activation_detected
                                      ? "Inhaler Press"
                                      : "Device Reading"}

                                  </span>

                                </td>

                                <td className="py-4 text-slate-300">
                                  {item.remaining_doses
                                    ?? "--"}
                                </td>

                              </tr>

                            ))

                        )}

                      </tbody>

                    </table>

                  </div>

                  {showAll && (

                    <p className="mt-4 text-xs text-slate-400">
                      Showing up to 100 recent records.
                    </p>

                  )}

                </section>

                {/* DISCLAIMER */}

                <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-5">

                  <p className="text-xs leading-6 text-slate-400">
                    SIMS-Cloud records inhaler presses
                    to support monitoring. A recorded
                    press does not confirm inhalation.
                    Missing records may affect results.
                    AI findings and review levels are
                    experimental and do not provide
                    medical diagnoses, prescribed dose
                    limits or treatment recommendations.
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
  warning = false,
  success = false,
}: {
  title: string;
  value: string;
  subtitle: string;
  warning?: boolean;
  success?: boolean;
}) {

  return (

    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">

      <p className="text-sm text-slate-400">
        {title}
      </p>

      <p
        className={`mt-3 break-words text-2xl font-bold ${
          warning
            ? "text-amber-400"
            : success
            ? "text-emerald-400"
            : "text-white"
        }`}
      >
        {value}
      </p>

      <p className="mt-2 text-xs text-slate-400">
        {subtitle}
      </p>

    </div>

  );
}

// ==========================================
// INFORMATION CARD
// ==========================================

function InfoCard({
  title,
  value,
  description,
}: {
  title: string;
  value: string;
  description: string;
}) {

  return (

    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

      <p className="text-sm text-slate-400">
        {title}
      </p>

      <p className="mt-3 break-words text-2xl font-bold text-cyan-400">
        {value}
      </p>

      <p className="mt-2 text-xs leading-5 text-slate-400">
        {description}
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

    <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-3">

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
// GRAPH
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

      <span className="mt-3 text-xs text-slate-300">
        {day}
      </span>

      <span className="mt-1 hidden text-[10px] text-slate-400 sm:block">
        {date}
      </span>

    </div>

  );

}

// ==========================================
// MALAYSIA DATE AND TIME
// ==========================================

function formatTime(
  dateString: string | null
) {

  if (
    !dateString ||
    Number.isNaN(Date.parse(dateString))
  ) {
    return "--";
  }

  return new Date(dateString).toLocaleTimeString(
    "en-MY",
    {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: TIME_ZONE,
    }
  );

}

function formatDate(
  dateString: string | null
) {

  if (
    !dateString ||
    Number.isNaN(Date.parse(dateString))
  ) {
    return "--";
  }

  return new Date(dateString).toLocaleDateString(
    "en-MY",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: TIME_ZONE,
    }
  );

}

function formatDateTime(
  dateString: string | null
) {

  if (
    !dateString ||
    Number.isNaN(Date.parse(dateString))
  ) {
    return "--";
  }

  return new Date(dateString).toLocaleString(
    "en-MY",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: TIME_ZONE,
    }
  );

}