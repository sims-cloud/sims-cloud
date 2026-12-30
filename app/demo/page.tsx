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
  | "COMBINED"
  | "LOW"
  | "NONE"
  | "GROUPS"
  | "WEEKLY_UP"
  | "WEEKLY_DOWN"
  | "LEARNING"
  | "SAME"
  | "CUSTOM";

type DemoRecord = {
  id: number;
  used_at: string;
  activation_detected: boolean;
};

type Scenario = {
  id: DemoMode;
  title: string;
  description: string;
  icon: string;
  color: string;
  active: string;
};

// ==========================================
// SIMULATION SETTINGS
// ==========================================

const DEMO_NOW = Date.parse(
  "2026-12-19T23:59:00+08:00"
);

const DAY = 86400000;

// ==========================================
// SIMULATION OPTIONS
// ==========================================

const scenarios: Scenario[] = [

  {
    id: "NORMAL",
    title: "Usual Pattern",
    description: "3 presses throughout the day",
    icon: "✓",
    color: "text-emerald-400",
    active: "border-emerald-400 bg-emerald-500/10",
  },

  {
    id: "RAPID",
    title: "Close Together",
    description: "3 presses within 10 minutes",
    icon: "⚡",
    color: "text-amber-400",
    active: "border-amber-400 bg-amber-500/10",
  },

  {
    id: "INCREASED",
    title: "Frequent Use",
    description: "8 presses throughout the day",
    icon: "↑",
    color: "text-orange-400",
    active: "border-orange-400 bg-orange-500/10",
  },

  {
    id: "COMBINED",
    title: "Frequent & Close Together",
    description: "8 presses including short gaps",
    icon: "!",
    color: "text-red-400",
    active: "border-red-400 bg-red-500/10",
  },

  {
    id: "LOW",
    title: "Low Usage",
    description: "Only one press today",
    icon: "↓",
    color: "text-blue-400",
    active: "border-blue-400 bg-blue-500/10",
  },

  {
    id: "NONE",
    title: "No Usage",
    description: "No presses recorded today",
    icon: "○",
    color: "text-slate-300",
    active: "border-slate-400 bg-slate-700/30",
  },

  {
    id: "GROUPS",
    title: "Repeated Groups",
    description: "Two groups of closely spaced presses",
    icon: "↻",
    color: "text-violet-400",
    active: "border-violet-400 bg-violet-500/10",
  },

  {
    id: "WEEKLY_UP",
    title: "Weekly Increase",
    description: "More presses over the last 7 days",
    icon: "↗",
    color: "text-orange-400",
    active: "border-orange-400 bg-orange-500/10",
  },

  {
    id: "WEEKLY_DOWN",
    title: "Weekly Decrease",
    description: "Fewer presses over the last 7 days",
    icon: "↘",
    color: "text-cyan-400",
    active: "border-cyan-400 bg-cyan-500/10",
  },

  {
    id: "LEARNING",
    title: "AI Learning",
    description: "Only 4 days of previous records",
    icon: "✦",
    color: "text-blue-400",
    active: "border-blue-400 bg-blue-500/10",
  },

  {
    id: "SAME",
    title: "Same Daily Pattern",
    description: "Identical usage every day",
    icon: "=",
    color: "text-purple-400",
    active: "border-purple-400 bg-purple-500/10",
  },

  {
    id: "CUSTOM",
    title: "Custom Simulation",
    description: "Create your own usage pattern",
    icon: "+",
    color: "text-cyan-300",
    active: "border-cyan-300 bg-cyan-500/15",
  },

];

// ==========================================
// SIMULATED PRESS TIMES
// ==========================================

const activationTimes: Record<DemoMode, number[]> = {

  NORMAL: [
    480, 840, 1200,
  ],

  RAPID: [
    480, 485, 490,
  ],

  INCREASED: [
    480, 570, 660, 750,
    840, 930, 1020, 1200,
  ],

  COMBINED: [
    480, 485, 490, 600,
    720, 840, 960, 1200,
  ],

  LOW: [
    720,
  ],

  NONE: [],

  GROUPS: [
    480, 485, 490,
    900, 905, 910,
  ],

  WEEKLY_UP: [
    480, 840, 1200,
  ],

  WEEKLY_DOWN: [
    480, 840, 1200,
  ],

  LEARNING: [
    480, 840, 1200,
  ],

  SAME: [
    480, 840, 1200,
  ],

  CUSTOM: [],

};

// ==========================================
// GENERATE SIMULATED RECORDS
// ==========================================

function generateDemoData(
  mode: DemoMode,
  todayTimes: number[]
) {

  const records: DemoRecord[] = [];

  function addUsage(
    daysAgo: number,
    minutes: number
  ) {

    records.push({

      id: records.length + 1,

      used_at: new Date(
        DEMO_NOW -
        daysAgo * DAY -
        (1439 - minutes) * 60000
      ).toISOString(),

      activation_detected: true,

    });

  }

  // TODAY'S RECORDS

  todayTimes.forEach((time) => {
    addUsage(0, time);
  });

  // PREVIOUS HISTORY

  const historyDays =
    mode === "LEARNING" ? 4 : 28;

  for (let d = 1; d <= historyDays; d++) {

    let times: number[];

    if (mode === "SAME") {

      times = [480, 840, 1200];

    } else if (
      mode === "WEEKLY_UP" &&
      d <= 6
    ) {

      times = [
        480, 570, 660, 750,
        840, 930, 1020, 1200,
      ];

    } else if (
      mode === "WEEKLY_DOWN" &&
      d <= 6
    ) {

      times = [720];

    } else {

      times =
        d === 1
          ? [480, 490, 1200]

          : d % 4 === 0
          ? [480, 840]

          : d % 5 === 0
          ? [480, 840, 1200, 1220]

          : [480, 840, 1200];

    }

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

function formatGap(minutes: number) {

  const hours = Math.floor(minutes / 60);

  const remaining = minutes % 60;

  if (hours === 0) {
    return `${remaining} min later`;
  }

  if (remaining === 0) {
    return `${hours} hr later`;
  }

  return `${hours} hr ${remaining} min later`;

}

// ==========================================
// MAIN PAGE
// ==========================================

export default function DemoPage() {

  const [mode, setMode] =
    useState<DemoMode>("NORMAL");

  const [customTimes, setCustomTimes] =
    useState<number[]>([]);

  const [inputTime, setInputTime] =
    useState("08:00");

  const [inputError, setInputError] =
    useState("");

  // ========================================
  // CUSTOM SIMULATION
  // ========================================

  function addCustomPress() {

    if (!inputTime) {

      setInputError("Please select a time.");

      return;

    }

    const [hour, minute] =
      inputTime.split(":").map(Number);

    const total = hour * 60 + minute;

    if (
      !Number.isInteger(total) ||
      total < 0 ||
      total > 1439
    ) {

      setInputError("Please select a valid time.");

      return;

    }

    setCustomTimes((previous) =>
      [...previous, total].sort(
        (a, b) => a - b
      )
    );

    setInputError("");

  }

  function removeCustomPress(index: number) {

    setCustomTimes((previous) =>
      previous.filter(
        (_, i) => i !== index
      )
    );

  }

  function resetDemo() {

    setMode("NORMAL");

    setCustomTimes([]);

    setInputTime("08:00");

    setInputError("");

  }

  // ========================================
  // RUN ACTUAL ANALYSIS
  // ========================================

  const times = useMemo(() => {

    return mode === "CUSTOM"
      ? customTimes
      : activationTimes[mode];

  }, [mode, customTimes]);

  const analysis = useMemo(() => {

    const records = generateDemoData(
      mode,
      times
    );

    return analyzeInhalerUsage(
      records,
      DEMO_NOW
    );

  }, [mode, times]);

  const personal =
    analysis.personalAnalysis;

  const ml =
    analysis.mlAnalysis;

  const currentScenario =
    scenarios.find(
      (item) => item.id === mode
    )!;

  const statisticalDetected =
    personal.baselineReady &&
    personal.anomalyDetected;

  const mlDetected =
    ml.score !== null &&
    ml.status === "Unusual pattern";

  const unusual =
    statisticalDetected || mlDetected;

  const learning =
    ml.score === null &&
    analysis.todayCount > 0;

  const noUsage =
    analysis.todayCount === 0;

  // ========================================
  // COUNT SHORT GAPS
  // ========================================

  const rapidCount = times.filter(
    (value, index) =>
      index > 0 &&
      value - times[index - 1] <= 15
  ).length;

  // ========================================
  // WEEKLY COMPARISON
  // ========================================

  const difference =
    analysis.last7Days -
    analysis.previous7Days;

  const weeklySummary =
    mode === "LEARNING"

      ? "Not enough records"

      : difference === 0

      ? "No change"

      : difference > 0

      ? `↑ ${difference} more ${
          difference === 1
            ? "press"
            : "presses"
        }`

      : `↓ ${Math.abs(difference)} fewer ${
          Math.abs(difference) === 1
            ? "press"
            : "presses"
        }`;

  const weeklyIncrease =
    mode !== "LEARNING" &&
    analysis.previous7Days > 0 &&
    analysis.last7Days >=
      analysis.previous7Days * 1.5;

  const frequentUse =
    analysis.todayCount >= 4;

  const previousDays =
    analysis.dailyCounts.slice(1, 8);

  const dailySpike =
    previousDays.filter(
      (count) => count > 0
    ).length >= 3 &&

    analysis.todayCount >=
      analysis.previousDailyAverage * 2 &&

    analysis.todayCount >
      Math.max(...previousDays);

  // ========================================
  // WEEKLY GRAPH
  // ========================================

  const weeklyData = analysis.dailyCounts
    .slice(0, 7)
    .reverse();

  const days = Array.from(
    { length: 7 },
    (_, index) => {

      if (index === 6) return "Today";

      return new Date(
        DEMO_NOW - (6 - index) * DAY
      ).toLocaleDateString("en-MY", {
        weekday: "short",
        timeZone: "Asia/Kuala_Lumpur",
      });

    }
  );

  const maxUsage = Math.max(
    ...weeklyData,
    8
  );

  // ========================================
  // AI RESULT
  // ========================================

  const aiTitle =
    noUsage

      ? "No Presses Recorded Today"

      : mlDetected

      ? "Unusual Pattern Detected"

      : ml.status ===
        "Insufficient pattern variety"

      ? "More Variety Needed"

      : learning

      ? "AI is Learning"

      : "No Unusual Pattern Detected";

  const aiMessage =
    noUsage

      ? "There are no recorded presses today for the AI to check."

      : mlDetected

      ? "AI found a difference in the number of presses or how close together they were."

      : ml.status ===
        "Insufficient pattern variety"

      ? "The previous records are too similar for the AI to compare different patterns."

      : learning

      ? "AI needs more previous records to understand the usual pattern."

      : "AI has not flagged an unusual pattern in today's recorded presses.";

  const aiStyle =
    noUsage

      ? "border-slate-700 bg-slate-950/50"

      : mlDetected

      ? "border-amber-500/30 bg-amber-500/10"

      : learning

      ? "border-blue-500/30 bg-blue-500/10"

      : "border-emerald-500/30 bg-emerald-500/10";

  const aiText =
    noUsage

      ? "text-slate-300"

      : mlDetected

      ? "text-amber-400"

      : learning

      ? "text-blue-400"

      : "text-emerald-400";

  // ========================================
  // DOCTOR ALERTS
  // ========================================

  const doctorAlerts: string[] = [];

  if (mlDetected) {

    doctorAlerts.push(
      "AI found an unusual usage pattern."
    );

  }

  if (statisticalDetected) {

    doctorAlerts.push(
      `${analysis.todayCount} presses were ` +
      `recorded today. The usual count is ` +
      `${personal.personalBaseline} on days ` +
      `with recorded use.`
    );

  }

  if (frequentUse) {

    doctorAlerts.push(
      `${analysis.todayCount} presses were ` +
      `recorded today. The prototype flags ` +
      `4 or more presses for review.`
    );

  }

  if (dailySpike) {

    doctorAlerts.push(
      "Today's recorded count is at least double " +
      "the previous 7-day average and higher " +
      "than every day in that period."
    );

  }

  if (weeklyIncrease) {

    doctorAlerts.push(
      `${analysis.last7Days} presses were recorded ` +
      `in the last 7 days, compared with ` +
      `${analysis.previous7Days} previously.`
    );

  }

  const doctorReview =
    doctorAlerts.length > 0;

  // ========================================
  // WEBSITE DESIGN
  // ========================================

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
              onClick={resetDemo}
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

              Same Number of Presses.

              <span className="block bg-gradient-to-r from-cyan-400 to-violet-400 bg-clip-text text-transparent">
                Different Patterns.
              </span>

            </h1>

            <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-300 md:text-base">
              Explore how AI learns from previous
              inhaler usage and identifies unusual
              changes in recorded activity.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">

              <span className="rounded-full bg-cyan-500/10 px-4 py-2 text-xs text-cyan-300">
                12 Interactive Scenarios
              </span>

              <span className="rounded-full bg-violet-500/10 px-4 py-2 text-xs text-violet-300">
                AI Usage Check
              </span>

              <span className="rounded-full bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">
                Doctor Alert Preview
              </span>

            </div>

          </div>

        </section>

        {/* DEMO NOTICE */}

        <div className="mt-5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">

          <p className="text-sm leading-6 text-amber-200">
            ⚠ Simulation Mode — All records are
            fictional. No real patient data is
            accessed or saved. These examples
            are not recommended usage schedules.
          </p>

        </div>

        {/* SCENARIO SELECTION */}

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

          <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">
            Step 01
          </p>

          <h2 className="mt-2 text-2xl font-bold">
            Choose a Usage Pattern
          </h2>

          <p className="mt-2 text-sm text-slate-400">
            Select any example or create your own
            usage pattern.
          </p>

          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">

            {scenarios.map((scenario) => (

              <button
                key={scenario.id}
                type="button"
                aria-pressed={mode === scenario.id}
                onClick={() => {
                  setMode(scenario.id);
                  setInputError("");
                }}
                className={`rounded-2xl border p-4 text-left transition-all duration-300 hover:-translate-y-1 ${
                  mode === scenario.id
                    ? scenario.active
                    : "border-slate-700 bg-slate-950/60 hover:border-slate-500"
                }`}
              >

                <div className="flex items-center justify-between">

                  <span
                    className={`text-2xl font-bold ${scenario.color}`}
                  >
                    {scenario.icon}
                  </span>

                  {mode === scenario.id && (

                    <span
                      className={`text-[10px] font-bold ${scenario.color}`}
                    >
                      SELECTED
                    </span>

                  )}

                </div>

                <p
                  className={`mt-3 text-sm font-bold ${scenario.color}`}
                >
                  {scenario.title}
                </p>

                <p className="mt-2 text-xs leading-5 text-slate-400">
                  {scenario.description}
                </p>

              </button>

            ))}

          </div>

        </section>

        {/* CUSTOM SIMULATION */}

        {mode === "CUSTOM" && (

          <section className="mt-6 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-6">

            <h2 className="text-xl font-bold text-cyan-300">
              Create Your Own Pattern
            </h2>

            <p className="mt-2 text-sm text-slate-300">
              Select a time and add a simulated
              inhaler press. AI will update its
              result automatically.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">

              <input
                type="time"
                aria-label="Simulated press time"
                value={inputTime}
                onChange={(event) =>
                  setInputTime(event.target.value)
                }
                className="rounded-xl border border-slate-600 bg-slate-900 px-5 py-3 text-white outline-none focus:border-cyan-400 [color-scheme:dark]"
              />

              <button
                type="button"
                onClick={addCustomPress}
                className="rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-300"
              >
                + Add Press
              </button>

              <button
                type="button"
                onClick={() => {
                  setCustomTimes([]);
                  setInputError("");
                }}
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-3 text-sm text-red-400"
              >
                Clear All
              </button>

            </div>

            {inputError && (

              <p className="mt-3 text-sm text-red-400">
                {inputError}
              </p>

            )}

            {customTimes.length > 0 && (

              <div className="mt-5 flex flex-wrap gap-2">

                {customTimes.map((time, index) => (

                  <button
                    key={index}
                    type="button"
                    onClick={() =>
                      removeCustomPress(index)
                    }
                    className="rounded-lg border border-cyan-500/20 bg-slate-900 px-4 py-2 text-sm text-cyan-300 hover:border-red-400"
                  >
                    {formatMinutes(time)} ×
                  </button>

                ))}

              </div>

            )}

            <p className="mt-4 text-xs text-slate-400">
              Select a recorded time to remove it.
              Repeated times are counted separately.
            </p>

          </section>

        )}

        {/* PATIENT DASHBOARD */}

        <section className="mt-10 flex flex-wrap items-center justify-between gap-4">

          <div>

            <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">
              Step 02 · Patient Dashboard Preview
            </p>

            <h2 className="mt-2 text-2xl font-bold">
              Alex • Demo Patient
            </h2>

            <p className="mt-2 text-sm text-slate-400">
              Device DEMO001 ·{" "}
              {mode === "LEARNING" ? 4 : 28} days
              of simulated history
            </p>

          </div>

          <span
            className={`rounded-full border px-4 py-2 text-sm font-semibold ${currentScenario.active} ${currentScenario.color}`}
          >
            {currentScenario.title}
          </span>

        </section>

        {/* SUMMARY CARDS */}

        <section className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">

          <DemoCard
            title="Today's Use"
            value={String(analysis.todayCount)}
            subtitle="Recorded presses"
            color="text-cyan-400"
          />

          <DemoCard
            title="Usual Daily Use"
            value={String(
              personal.personalBaseline ?? "--"
            )}
            subtitle="Typical presses on days with recorded use"
            color="text-emerald-400"
          />

          <DemoCard
            title="Short Gaps"
            value={String(rapidCount)}
            subtitle="Gaps of 15 minutes or less"
            color="text-amber-400"
          />

          <DemoCard
            title="Last Press"
            value={
              times.length > 0
                ? formatMinutes(
                    times[times.length - 1]
                  )
                : "--"
            }
            subtitle="Latest simulated press today"
            color="text-violet-400"
          />

        </section>

        {/* AI RESULTS */}

        <section className="mt-8 rounded-3xl border border-violet-500/30 bg-gradient-to-br from-violet-950/30 to-slate-900 p-6 md:p-8">

          <div className="flex items-center gap-4">

            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-2xl text-violet-400">
              ✦
            </div>

            <div>

              <p className="text-xs font-bold uppercase tracking-widest text-violet-400">
                Step 03
              </p>

              <h2 className="mt-1 text-2xl font-bold">
                AI Usage Check
              </h2>

            </div>

          </div>

          <div
            aria-live="polite"
            className={`mt-6 rounded-2xl border p-6 transition-all duration-500 ${aiStyle}`}
          >

            <div className="flex items-start gap-4">

              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-950/50 text-2xl font-bold ${aiText}`}
              >
                {noUsage
                  ? "○"
                  : mlDetected
                  ? "!"
                  : learning
                  ? "i"
                  : "✓"}
              </div>

              <div>

                <h3
                  className={`text-xl font-bold ${aiText}`}
                >
                  {aiTitle}
                </h3>

                <p className="mt-2 text-sm leading-6 text-slate-300">
                  {aiMessage}
                </p>

              </div>

            </div>

          </div>

          {/* TWO DIFFERENT CHECKS */}

          <div className="mt-6 grid gap-4 md:grid-cols-2">

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

              <p className="text-sm text-slate-400">
                Daily Count Check
              </p>

              <h3
                className={`mt-3 text-lg font-bold ${
                  statisticalDetected
                    ? "text-amber-400"
                    : !personal.baselineReady
                    ? "text-blue-400"
                    : "text-cyan-400"
                }`}
              >

                {noUsage
                  ? "No Presses Today"

                  : !personal.baselineReady
                  ? "More Records Needed"

                  : statisticalDetected
                  ? "Higher Than Usual"

                  : "No Unusual Increase"}

              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-400">
                Compares today's number of presses
                with the patient's usual daily count.
              </p>

            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">

              <p className="text-sm text-slate-400">
                AI Pattern Check
              </p>

              <h3
                className={`mt-3 text-lg font-bold ${aiText}`}
              >
                {aiTitle}
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-400">
                Checks both the number of presses
                and how close together they are.
              </p>

            </div>

          </div>

          {/* HOW AI WORKS */}

          <details className="mt-5 rounded-xl border border-slate-700 bg-slate-950/50">

            <summary className="cursor-pointer p-5 text-sm font-semibold text-violet-300">
              How does our AI work?
            </summary>

            <div className="grid gap-4 px-5 pb-5 md:grid-cols-3">

              <ExplanationCard
                number="01"
                title="Learn"
                description="AI studies previous records to understand common usage patterns."
              />

              <ExplanationCard
                number="02"
                title="Compare"
                description="AI compares today's number of presses and short gaps with previous records."
              />

              <ExplanationCard
                number="03"
                title="Highlight"
                description="An unusual pattern can trigger an alert for the doctor to review."
              />

            </div>

            <p className="px-5 pb-5 text-xs leading-6 text-slate-400">
              This prototype uses Isolation Forest.
              It needs at least 14 eligible days
              with three different usage patterns.
              The model currently has {ml.n} eligible
              days for this simulation.
            </p>

          </details>

        </section>

        {/* WEEKLY COMPARISON */}

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

          <h2 className="text-xl font-bold">
            Weekly Comparison
          </h2>

          <p className="mt-2 text-sm text-slate-400">
            Compare recorded presses over two weeks.
          </p>

          <div className="mt-5 grid gap-4 sm:grid-cols-3">

            <DemoCard
              title="Last 7 Days"
              value={String(analysis.last7Days)}
              subtitle={
                mode === "LEARNING"
                  ? "Partial records"
                  : "Recorded presses"
              }
              color="text-cyan-400"
            />

            <DemoCard
              title="Previous 7 Days"
              value={
                mode === "LEARNING"
                  ? "--"
                  : String(analysis.previous7Days)
              }
              subtitle="Recorded presses"
              color="text-white"
            />

            <DemoCard
              title="Weekly Summary"
              value={weeklySummary}
              subtitle="Compared with the previous 7 days"
              color="text-violet-400"
            />

          </div>

        </section>

        {/* GRAPH AND TIMELINE */}

        <section className="mt-6 grid gap-6 lg:grid-cols-3">

          {/* WEEKLY GRAPH */}

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-2">

            <h3 className="text-xl font-bold">
              Last 7 Days
            </h3>

            <p className="mt-2 text-sm text-slate-400">
              Number of presses recorded each day.
            </p>

            <div className="mt-8 flex items-end justify-between gap-2">

              {weeklyData.map((count, index) => {

                const missing =
                  mode === "LEARNING" &&
                  index < 2;

                return (

                  <div
                    key={index}
                    className="flex min-w-0 flex-1 flex-col items-center"
                  >

                    <span className="mb-3 text-sm font-bold text-cyan-400">
                      {missing ? "--" : count}
                    </span>

                    <div className="flex h-44 w-full items-end justify-center border-b border-slate-700">

                      <div
                        className={`w-full max-w-12 rounded-t-lg transition-all duration-700 ${
                          index === 6 && unusual
                            ? "bg-gradient-to-t from-amber-600 to-amber-300"
                            : "bg-gradient-to-t from-cyan-700 to-cyan-300"
                        }`}
                        style={{
                          height: `${
                            missing
                              ? 0
                              : (count / maxUsage) * 100
                          }%`,
                        }}
                      />

                    </div>

                    <span className="mt-3 text-[11px] text-slate-400 sm:text-xs">
                      {days[index]}
                    </span>

                  </div>

                );

              })}

            </div>

            {mode === "LEARNING" && (

              <p className="mt-4 text-xs text-slate-400">
                -- indicates unavailable records.
              </p>

            )}

          </div>

          {/* TIMELINE */}

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">

            <h3 className="text-xl font-bold">
              Today's Presses
            </h3>

            <p className="mt-2 text-sm text-slate-400">
              Time between each press.
            </p>

            <div className="mt-5 max-h-80 space-y-3 overflow-y-auto">

              {times.length === 0 ? (

                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-6 text-center text-sm text-slate-400">
                  No presses recorded.
                </div>

              ) : (

                times.map((time, index) => {

                  const gap =
                    index === 0
                      ? null
                      : time - times[index - 1];

                  const rapid =
                    gap !== null &&
                    gap <= 15;

                  return (

                    <div
                      key={index}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                        rapid
                          ? "border-amber-500/30 bg-amber-500/10"
                          : "border-slate-800 bg-slate-950/50"
                      }`}
                    >

                      <div className="flex items-center gap-3">

                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            rapid
                              ? "bg-amber-400"
                              : "bg-cyan-400"
                          }`}
                        />

                        <span className="text-sm font-semibold">
                          {formatMinutes(time)}
                        </span>

                      </div>

                      <span
                        className={`text-right text-xs ${
                          rapid
                            ? "text-amber-400"
                            : "text-slate-400"
                        }`}
                      >

                        {gap === null
                          ? "First press"
                          : formatGap(gap)}

                      </span>

                    </div>

                  );

                })

              )}

            </div>

          </div>

        </section>

        {/* DOCTOR ALERT PREVIEW */}

        <section className="mt-8 rounded-3xl border border-slate-800 bg-slate-900 p-6 md:p-8">

          <div className="flex flex-wrap items-center justify-between gap-4">

            <div>

              <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">
                Step 04 · Doctor Dashboard
              </p>

              <h2 className="mt-2 text-2xl font-bold">
                Doctor Alert Preview
              </h2>

            </div>

            <span
              className={`rounded-full px-4 py-2 text-xs font-semibold ${
                doctorReview
                  ? "bg-amber-500/10 text-amber-400"
                  : learning || noUsage
                  ? "bg-blue-500/10 text-blue-400"
                  : "bg-emerald-500/10 text-emerald-400"
              }`}
            >

              {doctorReview
                ? "Needs Review"
                : learning
                ? "Learning"
                : noUsage
                ? "No Presses Today"
                : "No Usage Alerts"}

            </span>

          </div>

          <div
            className={`mt-6 rounded-2xl border p-6 ${
              doctorReview
                ? "border-amber-500/30 bg-amber-500/5"
                : "border-slate-700 bg-slate-950/50"
            }`}
          >

            <div className="flex items-center gap-4">

              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-cyan-500/10 text-lg font-bold text-cyan-400">
                A
              </div>

              <div>

                <h3 className="font-bold text-white">
                  Alex • Demo Patient
                </h3>

                <p className="mt-1 text-xs text-slate-400">
                  Device ID · DEMO001
                </p>

              </div>

            </div>

            <div className="mt-5 space-y-3">

              {doctorReview ? (

                doctorAlerts.map((alert, index) => (

                  <div
                    key={index}
                    className="flex items-start gap-3 rounded-xl bg-amber-500/5 p-4"
                  >

                    <span className="font-bold text-amber-400">
                      !
                    </span>

                    <p className="text-sm leading-6 text-slate-300">
                      {alert}
                    </p>

                  </div>

                ))

              ) : (

                <p className="text-sm leading-6 text-slate-300">

                  {noUsage

                    ? "No presses were recorded today."

                    : learning

                    ? "More records or different patterns are needed for AI analysis."

                    : "No usage alerts were triggered by these simulated records."}

                </p>

              )}

            </div>

          </div>

          <p className="mt-4 text-xs leading-5 text-slate-400">
            This is a preview only. No notification
            is sent to a real doctor.
          </p>

        </section>

        {/* FOOTER */}

        <footer className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">

          <p className="text-center text-sm font-bold text-cyan-400">
            SIMS-CLOUD • Smart Inhaler Monitoring System
          </p>

          <p className="mx-auto mt-3 max-w-3xl text-center text-xs leading-6 text-slate-400">
            This demonstration uses simulated
            data. Recorded presses do not confirm
            actual inhalation. AI results and alert
            rules are experimental and cannot
            diagnose illness, predict asthma attacks
            or determine prescribed dosage.
          </p>

        </footer>

      </div>

    </main>

  );

}

// ==========================================
// SUMMARY CARD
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

    <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5">

      <p className="text-sm text-slate-400">
        {title}
      </p>

      <p
        className={`mt-3 break-words text-2xl font-bold ${color}`}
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
// EXPLANATION CARD
// ==========================================

function ExplanationCard({
  number,
  title,
  description,
}: {
  number: string;
  title: string;
  description: string;
}) {

  return (

    <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">

      <p className="text-2xl font-bold text-violet-400">
        {number}
      </p>

      <h3 className="mt-3 font-bold text-white">
        {title}
      </h3>

      <p className="mt-2 text-sm leading-6 text-slate-400">
        {description}
      </p>

    </div>

  );

}