"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { analyzeInhalerUsage } from "@/lib/inhalerAnalysis";

// ==========================================
// SIMS-CLOUD INTERACTIVE AI DEMO
// ==========================================

type DemoMode =
  | "NORMAL"
  | "RAPID"
  | "INCREASED"
  | "COMBINED";

type DemoRecord = {
  id: number;
  used_at: string;
  activation_detected: boolean;
};

// ==========================================
// SIMULATION SETTINGS
// ==========================================

const DEMO_NOW = Date.parse(
  "2026-12-19T23:59:00+08:00"
);

const scenarios: {
  id: DemoMode;
  title: string;
  description: string;
  icon: string;
  color: string;
  active: string;
}[] = [
  {
    id: "NORMAL",
    title: "Normal Pattern",
    description: "3 activations throughout the day",
    icon: "✓",
    color: "text-emerald-400",
    active: "border-emerald-400 bg-emerald-500/10",
  },
  {
    id: "RAPID",
    title: "Rapid Activation",
    description: "3 activations within 10 minutes",
    icon: "⚡",
    color: "text-violet-400",
    active: "border-violet-400 bg-violet-500/10",
  },
  {
    id: "INCREASED",
    title: "Increased Usage",
    description: "8 activations throughout the day",
    icon: "↗",
    color: "text-amber-400",
    active: "border-amber-400 bg-amber-500/10",
  },
  {
    id: "COMBINED",
    title: "Combined Anomaly",
    description: "Increased and rapid activations",
    icon: "!",
    color: "text-red-400",
    active: "border-red-400 bg-red-500/10",
  },
];

// ==========================================
// SIMULATED ACTIVATION TIMES
// ==========================================

const activationTimes: Record<DemoMode, number[]> = {
  NORMAL: [480, 840, 1200],

  RAPID: [480, 485, 490],

  INCREASED: [
    480, 570, 660, 750,
    840, 930, 1020, 1200,
  ],

  COMBINED: [
    480, 485, 490, 600,
    720, 840, 960, 1200,
  ],
};

// ==========================================
// GENERATE SIMULATED RECORDS
// ==========================================

function generateDemoData(mode: DemoMode) {
  const records: DemoRecord[] = [];

  function addUsage(
    daysAgo: number,
    minutes: number
  ) {
    records.push({
      id: records.length + 1,

      used_at: new Date(
        DEMO_NOW -
        daysAgo * 86400000 -
        (1439 - minutes) * 60000
      ).toISOString(),

      activation_detected: true,
    });
  }

  // Today's simulated activity

  activationTimes[mode].forEach((time) => {
    addUsage(0, time);
  });

  // Previous 28 days of simulated activity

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

  return records;
}

// ==========================================
// TIME FORMAT
// ==========================================

function formatMinutes(minutes: number) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;

  const period = hour >= 12 ? "PM" : "AM";

  return `${hour % 12 || 12}:${String(
    minute
  ).padStart(2, "0")} ${period}`;
}

// ==========================================
// MAIN DEMO PAGE
// ==========================================

export default function DemoPage() {
  const [mode, setMode] =
    useState<DemoMode>("NORMAL");

  const analysis = useMemo(() => {
    const records = generateDemoData(mode);

    return analyzeInhalerUsage(
      records,
      DEMO_NOW
    );
  }, [mode]);

  const personal = analysis.personalAnalysis;
  const ml = analysis.mlAnalysis;

  const statisticalDetected =
    personal.baselineReady &&
    personal.anomalyDetected;

  const mlDetected =
    ml.score !== null &&
    ml.status === "Unusual pattern";

  const anomalyDetected =
    statisticalDetected || mlDetected;

  const bothDetected =
    statisticalDetected && mlDetected;

  const currentScenario = scenarios.find(
    (item) => item.id === mode
  )!;

  const times = activationTimes[mode];

  const rapidCount = times.filter(
    (value, index) =>
      index > 0 &&
      value - times[index - 1] <= 15
  ).length;

  // ==========================================
  // WEEKLY ACTIVITY GRAPH
  // ==========================================

  const weeklyData = analysis.dailyCounts
    .slice(0, 7)
    .reverse();

  const days = [
    "Sun",
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Today",
  ];

  const maxUsage = Math.max(
    ...weeklyData,
    8
  );

  // ==========================================
  // DOCTOR ALERT
  // ==========================================

  const alertTitle = bothDetected
    ? "Combined Anomaly Detected"
    : mlDetected
    ? "ML Anomaly Detected"
    : statisticalDetected
    ? "Statistical Anomaly Detected"
    : "No Anomaly Flagged";

  const alertDescription = bothDetected
    ? "Both statistical analysis and machine learning have identified unusual recorded activity."

    : mlDetected
    ? "Machine learning identified an unusual activity pattern even though the daily activation count remains below the statistical threshold."

    : statisticalDetected
    ? "The recorded activation count has reached or exceeded the personalised statistical threshold."

    : "Neither detection method has flagged this simulated activity pattern.";

  return (
    <main className="min-h-screen bg-slate-950 text-white">

      {/* NAVIGATION */}
      <header className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/95 backdrop-blur-xl">

        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4">

          <Image
            src="/sims-cloud-logo.png"
            alt="SIMS-CLOUD"
            width={190}
            height={65}
            priority
            className="h-auto w-36 sm:w-48"
          />

          <div className="flex items-center gap-3">

            <span className="hidden rounded-full border border-violet-500/30 bg-violet-500/10 px-4 py-2 text-xs font-semibold text-violet-400 sm:block">
              Interactive AI Demo
            </span>

            <button
              type="button"
              onClick={() => setMode("NORMAL")}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-300 transition hover:border-cyan-400 hover:text-cyan-400"
            >
              ↻ Reset Demo
            </button>

          </div>

        </div>

      </header>

      <div className="mx-auto max-w-7xl px-5 py-8">

        {/* HERO SECTION */}
        <section className="relative overflow-hidden rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-cyan-950/50 via-slate-900 to-violet-950/40 p-7 md:p-10">

          <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-cyan-500/10 blur-3xl" />

          <div className="relative">

            <p className="text-xs font-bold uppercase tracking-[0.3em] text-cyan-400">
              SIMS-CLOUD Innovation Showcase
            </p>

            <h1 className="mt-4 text-3xl font-bold leading-tight md:text-5xl">
              Explore Inhaler
              <span className="block bg-gradient-to-r from-cyan-400 to-violet-400 bg-clip-text text-transparent">
                Intelligence
              </span>
            </h1>

            <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-300 md:text-base">
              Discover how statistical analysis and
              machine learning identify changes in
              recorded inhaler activity.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">

              <span className="rounded-full bg-cyan-500/10 px-4 py-2 text-xs font-medium text-cyan-300">
                Statistical Analysis
              </span>

              <span className="rounded-full bg-violet-500/10 px-4 py-2 text-xs font-medium text-violet-300">
                Machine Learning
              </span>

              <span className="rounded-full bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-300">
                Automated Alerts
              </span>

            </div>

          </div>

        </section>

        {/* SIMULATION NOTICE */}
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">

          <span className="text-lg text-amber-400">
            ⚠
          </span>

          <p className="text-sm leading-6 text-amber-200">
            Demonstration mode. All patient identities
            and activity records are simulated.
            No real patient data is used.
          </p>

        </div>

        {/* SIMULATION CONTROLS */}
        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-400">
            Interactive Simulation
          </p>

          <h2 className="mt-2 text-2xl font-bold">
            Choose a Scenario
          </h2>

          <p className="mt-2 text-sm text-slate-400">
            Select a scenario to explore how the
            detection system responds.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">

            {scenarios.map((scenario) => (

              <button
                key={scenario.id}
                type="button"
                aria-pressed={mode === scenario.id}
                onClick={() => setMode(scenario.id)}
                className={`rounded-2xl border p-5 text-left transition-all duration-300 hover:-translate-y-1 ${
                  mode === scenario.id
                    ? scenario.active
                    : "border-slate-700 bg-slate-950/60 hover:border-slate-500"
                }`}
              >

                <div className="flex items-center justify-between">

                  <span className={`text-3xl ${scenario.color}`}>
                    {scenario.icon}
                  </span>

                  {mode === scenario.id && (
                    <span className={`text-xs font-bold ${scenario.color}`}>
                      ACTIVE
                    </span>
                  )}

                </div>

                <h3 className={`mt-4 font-bold ${scenario.color}`}>
                  {scenario.title}
                </h3>

                <p className="mt-2 text-xs leading-5 text-slate-400">
                  {scenario.description}
                </p>

              </button>

            ))}

          </div>

        </section>

        {/* PATIENT HEADER */}
        <section className="mt-10 flex flex-wrap items-center justify-between gap-4">

          <div>

            <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-400">
              Patient Dashboard Preview
            </p>

            <h2 className="mt-2 text-2xl font-bold">
              Alex • Demo Patient
            </h2>

            <p className="mt-2 text-sm text-slate-400">
              Device DEMO001 · 28 days of simulated history
            </p>

          </div>

          <span className={`rounded-full border px-4 py-2 text-sm font-semibold ${currentScenario.active} ${currentScenario.color}`}>
            {currentScenario.title}
          </span>

        </section>

        {/* SUMMARY CARDS */}
        <section className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">

          <DemoCard
            title="Today's Activity"
            value={String(analysis.todayCount)}
            subtitle="Recorded activations"
            color="text-cyan-400"
          />

          <DemoCard
            title="Personal Baseline"
            value={String(
              personal.personalBaseline ?? "--"
            )}
            subtitle="Median per active day"
            color="text-emerald-400"
          />

          <DemoCard
            title="Adaptive Threshold"
            value={String(
              personal.adaptiveThreshold ?? "--"
            )}
            subtitle="Statistical threshold"
            color="text-violet-400"
          />

          <DemoCard
            title="Rapid Activations"
            value={String(rapidCount)}
            subtitle="Consecutive intervals ≤ 15 min"
            color="text-amber-400"
          />

        </section>

        {/* GRAPH AND TIMELINE */}
        <section className="mt-6 grid gap-6 lg:grid-cols-3">

          {/* WEEKLY GRAPH */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-2">

            <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
              Activity Analytics
            </p>

            <h3 className="mt-2 text-xl font-bold">
              7-Day Usage Trend
            </h3>

            <div className="mt-8 flex items-end justify-between gap-2">

              {weeklyData.map((count, index) => (

                <div
                  key={index}
                  className="flex min-w-0 flex-1 flex-col items-center"
                >

                  <span className="mb-3 text-sm font-bold text-cyan-400">
                    {count}
                  </span>

                  <div className="flex h-44 w-full items-end justify-center border-b border-slate-700">

                    <div
                      className={`w-full max-w-12 rounded-t-lg transition-all duration-700 ${
                        index === 6 && anomalyDetected
                          ? "bg-gradient-to-t from-amber-600 to-amber-300"
                          : "bg-gradient-to-t from-cyan-700 to-cyan-300"
                      }`}
                      style={{
                        height: `${(count / maxUsage) * 100}%`,
                      }}
                    />

                  </div>

                  <span className="mt-3 text-[11px] text-slate-400 sm:text-xs">
                    {days[index]}
                  </span>

                </div>

              ))}

            </div>

          </div>

          {/* ACTIVATION TIMELINE */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">

            <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
              Activity Timeline
            </p>

            <h3 className="mt-2 text-xl font-bold">
              Today's Activations
            </h3>

            <div className="mt-5 space-y-3">

              {times.map((time, index) => {

                const rapid =
                  index > 0 &&
                  time - times[index - 1] <= 15;

                return (
                  <div
                    key={index}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
                      rapid
                        ? "border-amber-500/30 bg-amber-500/10"
                        : "border-slate-800 bg-slate-950/50"
                    }`}
                  >

                    <div className="flex items-center gap-3">

                      <span className={`h-2.5 w-2.5 rounded-full ${
                        rapid
                          ? "bg-amber-400"
                          : "bg-cyan-400"
                      }`} />

                      <span className="text-sm font-semibold">
                        {formatMinutes(time)}
                      </span>

                    </div>

                    <span className={`text-xs ${
                      rapid
                        ? "text-amber-400"
                        : "text-slate-400"
                    }`}>
                      {rapid ? "Rapid" : "Recorded"}
                    </span>

                  </div>
                );
              })}

            </div>

          </div>

        </section>

        {/* AI INTELLIGENCE */}
        <section className="mt-8 rounded-3xl border border-violet-500/30 bg-gradient-to-br from-violet-950/30 to-slate-900 p-6 md:p-8">

          <div className="flex flex-wrap items-center justify-between gap-4">

            <div>

              <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-400">
                Machine Learning Analytics
              </p>

              <h2 className="mt-2 text-2xl font-bold">
                AI Pattern Intelligence
              </h2>

            </div>

            <span className="rounded-full bg-violet-500/10 px-4 py-2 text-xs font-semibold text-violet-400">
              Isolation Forest
            </span>

          </div>

          <div className="mt-7 grid gap-6 md:grid-cols-2">

            {/* ANOMALY SCORE */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-6">

              <p className="text-sm text-slate-400">
                AI Anomaly Score
              </p>

              <p className={`mt-3 text-5xl font-bold ${
                mlDetected
                  ? "text-amber-400"
                  : "text-violet-400"
              }`}>
                {ml.score?.toFixed(3) ?? "--"}
              </p>

              <div className="relative mt-7 h-4 rounded-full bg-slate-800">

                <div
                  className={`h-full rounded-full transition-all duration-700 ${
                    mlDetected
                      ? "bg-gradient-to-r from-amber-500 to-orange-400"
                      : "bg-gradient-to-r from-violet-500 to-cyan-400"
                  }`}
                  style={{
                    width: `${(ml.score ?? 0) * 100}%`,
                  }}
                />

                <div
                  className="absolute -top-2 h-8 w-0.5 bg-white"
                  style={{ left: "62%" }}
                />

              </div>

              <div className="mt-3 flex justify-between text-xs text-slate-400">
                <span>0.000</span>
                <span>Threshold 0.620</span>
                <span>1.000</span>
              </div>

              <p className="mt-5 text-xs leading-5 text-slate-400">
                Higher scores indicate more unusual
                activity within this model.
              </p>

            </div>

            {/* MODEL INFORMATION */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-6">

              <h3 className="font-bold">
                Model Information
              </h3>

              <div className="mt-5 space-y-4">

                <DemoRow
                  label="Algorithm"
                  value="Isolation Forest"
                />

                <DemoRow
                  label="Learning Type"
                  value="Unsupervised"
                />

                <DemoRow
                  label="Training Days"
                  value={String(ml.n)}
                />

                <DemoRow
                  label="Isolation Trees"
                  value="128"
                />

                <DemoRow
                  label="Behavioural Features"
                  value="3"
                />

              </div>

            </div>

          </div>

          {/* DETECTION RESULTS */}
          <div className="mt-6 grid gap-5 md:grid-cols-2">

            <div className={`rounded-2xl border p-5 ${
              statisticalDetected
                ? "border-amber-500/30 bg-amber-500/5"
                : "border-cyan-500/20 bg-cyan-500/5"
            }`}>

              <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                Statistical Detection
              </p>

              <h3 className={`mt-3 text-lg font-bold ${
                statisticalDetected
                  ? "text-amber-400"
                  : "text-cyan-400"
              }`}>
                {personal.anomalyStatus}
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-400">
                Compares today's recorded activity
                with the patient's personalised
                Median and MAD threshold.
              </p>

            </div>

            <div className={`rounded-2xl border p-5 ${
              mlDetected
                ? "border-amber-500/30 bg-amber-500/5"
                : "border-violet-500/20 bg-violet-500/5"
            }`}>

              <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                Machine Learning Detection
              </p>

              <h3 className={`mt-3 text-lg font-bold ${
                mlDetected
                  ? "text-amber-400"
                  : "text-violet-400"
              }`}>
                {ml.status}
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-400">
                Analyses daily frequency, night-time
                activity and rapid activation patterns.
              </p>

            </div>

          </div>

        </section>

        {/* DOCTOR PORTAL PREVIEW */}
        <section
          aria-live="polite"
          className="mt-8 rounded-3xl border border-slate-800 bg-slate-900 p-6 md:p-8"
        >

          <div className="flex flex-wrap items-center justify-between gap-4">

            <div>

              <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-400">
                Healthcare Provider Portal
              </p>

              <h2 className="mt-2 text-2xl font-bold">
                Doctor Alert Preview
              </h2>

            </div>

            <span className={`rounded-full px-4 py-2 text-xs font-semibold ${
              anomalyDetected
                ? "bg-amber-500/10 text-amber-400"
                : "bg-emerald-500/10 text-emerald-400"
            }`}>
              {anomalyDetected
                ? "1 Anomaly Alert"
                : "0 Anomaly Alerts"}
            </span>

          </div>

          <div className={`mt-6 rounded-2xl border p-6 transition-all duration-500 ${
            anomalyDetected
              ? "border-amber-500/30 bg-amber-500/5"
              : "border-emerald-500/20 bg-emerald-500/5"
          }`}>

            <div className="flex items-start gap-4">

              <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-2xl font-bold ${
                anomalyDetected
                  ? "bg-amber-500/10 text-amber-400"
                  : "bg-emerald-500/10 text-emerald-400"
              }`}>
                {anomalyDetected ? "!" : "✓"}
              </div>

              <div>

                <h3 className={`text-xl font-bold ${
                  anomalyDetected
                    ? "text-amber-400"
                    : "text-emerald-400"
                }`}>
                  {alertTitle}
                </h3>

                <p className="mt-3 font-semibold text-white">
                  Alex • Demo Patient
                </p>

                <p className="mt-1 text-xs text-slate-400">
                  Device DEMO001
                </p>

                <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
                  {alertDescription}
                </p>

                <div className="mt-5 flex flex-wrap gap-3">

                  <span className="rounded-lg bg-slate-950/60 px-3 py-2 text-xs text-cyan-400">
                    Activations: {analysis.todayCount}
                  </span>

                  <span className="rounded-lg bg-slate-950/60 px-3 py-2 text-xs text-violet-400">
                    ML Score: {ml.score?.toFixed(3) ?? "--"}
                  </span>

                  <span className="rounded-lg bg-slate-950/60 px-3 py-2 text-xs text-emerald-400">
                    Baseline: {personal.personalBaseline ?? "--"}
                  </span>

                </div>

              </div>

            </div>

          </div>

        </section>

        {/* FOOTER */}
        <footer className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">

          <p className="text-center text-sm font-bold text-cyan-400">
            SIMS-CLOUD • Smart Inhaler Monitoring System
          </p>

          <p className="mx-auto mt-3 max-w-3xl text-center text-xs leading-6 text-slate-400">
            Interactive prototype demonstration using
            simulated data. Statistical and machine
            learning outputs are experimental.
            Anomaly scores do not represent medical
            risk or predict asthma attacks.
          </p>

        </footer>

      </div>

    </main>
  );
}

// ==========================================
// SUMMARY CARD COMPONENT
// ==========================================

function DemoCard({
  title,
  value,
  subtitle,
  color,
}: {
  title: string;
  value: string;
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

      <p className="mt-2 text-xs leading-5 text-slate-500">
        {subtitle}
      </p>

    </div>
  );
}

// ==========================================
// INFORMATION ROW COMPONENT
// ==========================================

function DemoRow({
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

      <span className="text-right text-sm font-semibold text-cyan-400">
        {value}
      </span>

    </div>
  );
}