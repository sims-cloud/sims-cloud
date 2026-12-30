// ==========================================
// SIMS-CLOUD SMART USAGE ANALYSIS
// ==========================================

export type UsageRecord = {
  id: number;
  used_at: string | null;
  activation_detected: boolean;
};

const DAY = 86400000;

const MALAYSIA_OFFSET =
  8 * 60 * 60 * 1000;

// ==========================================
// MAIN ANALYSIS
// ==========================================

export function analyzeInhalerUsage(
  usage: UsageRecord[],
  now = Date.now()
) {

  const today = Math.floor(
    (now + MALAYSIA_OFFSET) / DAY
  );

  let last7Days = 0;

  let previous7Days = 0;

  let last30Days = 0;

  const dailyCounts =
    Array<number>(30).fill(0);

  const seen = new Set<number>();

  // ========================================
  // COUNT RECORDED PRESSES
  // ========================================

  for (const item of usage) {

    if (!item.activation_detected) continue;

    if (!item.used_at) continue;

    if (seen.has(item.id)) continue;

    const timestamp =
      Date.parse(item.used_at);

    if (!Number.isFinite(timestamp)) {
      continue;
    }

    if (timestamp > now) continue;

    const localTime =
      timestamp + MALAYSIA_OFFSET;

    const usageDay =
      Math.floor(localTime / DAY);

    const daysAgo =
      today - usageDay;

    if (daysAgo < 0 || daysAgo >= 30) {
      continue;
    }

    seen.add(item.id);

    dailyCounts[daysAgo]++;

    last30Days++;

    if (daysAgo < 7) {
      last7Days++;
    }

    if (daysAgo >= 7 && daysAgo < 14) {
      previous7Days++;
    }

  }

  // ========================================
  // TODAY'S USE
  // ========================================

  const todayCount = dailyCounts[0];

  // ========================================
  // DAILY AVERAGE
  // ========================================

  const dailyAverage = Number(
    (last7Days / 7).toFixed(2)
  );

  // ========================================
  // WEEKLY COMPARISON
  // ========================================

  const difference =
    last7Days - previous7Days;

  const percentageChange =
    previous7Days > 0
      ? Number(
          (
            (difference / previous7Days)
            * 100
          ).toFixed(1)
        )
      : null;

  let trend = "No comparison yet";

  if (previous7Days > 0) {

    if (difference > 0) {
      trend = "Increasing";
    } else if (difference < 0) {
      trend = "Decreasing";
    } else {
      trend = "Stable";
    }

  }

  // ========================================
  // WEEKLY SUMMARY
  // ========================================

  const weeklySummary =
    last7Days === 0 && previous7Days === 0

      ? "No presses recorded"

      : difference === 0

      ? "No change"

      : difference > 0

      ? `${difference} more ${
          difference === 1
            ? "press"
            : "presses"
        }`

      : `${Math.abs(difference)} fewer ${
          Math.abs(difference) === 1
            ? "press"
            : "presses"
        }`;

  // ========================================
  // AUTOMATIC USAGE SUMMARY
  // ========================================

  const insights: string[] = [];

  insights.push(
    `${last7Days} ${
      last7Days === 1 ? "press" : "presses"
    } recorded in the last 7 days.`
  );

  if (last7Days === 0 && previous7Days === 0) {

    insights.push(
      "No presses were recorded in the last 14 days."
    );

  } else if (difference > 0) {

    insights.push(
      `${weeklySummary} than in the previous 7 days.`
    );

  } else if (difference < 0) {

    insights.push(
      `${weeklySummary} than in the previous 7 days.`
    );

  } else {

    insights.push(
      "The same number of presses was recorded in both weeks."
    );

  }

  // ========================================
  // ALERT TYPES
  // ========================================

  const patternAlerts: {
    title: string;
    message: string;
    type: "info" | "attention";
  }[] = [];

  // ========================================
  // PREVIOUS SEVEN DAYS
  // ========================================

  const previousDays =
    dailyCounts.slice(1, 8);

  const previousDailyAverage =
    previousDays.reduce(
      (sum, count) => sum + count,
      0
    ) / 7;

  const activeBaselineDays =
    previousDays.filter(
      (count) => count > 0
    ).length;

  // ========================================
  // WEEKLY INCREASE
  // ========================================

  if (
    previous7Days > 0 &&
    last7Days >= previous7Days * 1.5
  ) {

    patternAlerts.push({

      title: "More Presses This Week",

      message:
        `${last7Days} presses were recorded ` +
        `in the last 7 days, compared with ` +
        `${previous7Days} in the previous 7 days.`,

      type: "attention",

    });

  }

  // ========================================
  // DAILY INCREASE
  // ========================================

  if (
    activeBaselineDays >= 3 &&
    todayCount >= previousDailyAverage * 2 &&
    todayCount > Math.max(...previousDays)
  ) {

    patternAlerts.push({

      title: "More Presses Than Usual",

      message:
        `${todayCount} presses were recorded today. ` +
        `The previous 7-day average was ` +
        `${previousDailyAverage.toFixed(1)} ` +
        `presses per day.`,

      type: "attention",

    });

  }

  // ========================================
  // NOT ENOUGH RECORDS
  // ========================================

  if (
    previous7Days === 0 ||
    activeBaselineDays < 3
  ) {

    patternAlerts.push({

      title: "Still Learning",

      message:
        "More records are needed to understand " +
        "the usual usage pattern.",

      type: "info",

    });

  }

  // ========================================
  // PERSONAL USAGE ANALYSIS
  // ========================================

  const history = dailyCounts
    .slice(1, 29)
    .filter((count) => count > 0);

  const ready = history.length >= 7;

  // ========================================
  // MEDIAN
  // ========================================

  function median(values: number[]) {

    const sorted = [...values].sort(
      (a, b) => a - b
    );

    const middle =
      Math.floor(sorted.length / 2);

    return (
      sorted[middle] +
      sorted[
        Math.floor(
          (sorted.length - 1) / 2
        )
      ]
    ) / 2;

  }

  // ========================================
  // USUAL DAILY USE
  // ========================================

  const typical =
    ready
      ? median(history)
      : null;

  // ========================================
  // CALCULATE NORMAL VARIATION
  // ========================================

  const mad =
    typical === null

      ? null

      : median(
          history.map(
            (count) =>
              Math.abs(count - typical)
          )
        );

  // ========================================
  // PERSONAL REVIEW LEVEL
  // ========================================

  const threshold =
    typical === null || mad === null

      ? null

      : Math.ceil(
          typical + Math.max(2, 3 * mad)
        );

  const unusualToday =
    threshold !== null &&
    todayCount >= threshold;

  // ========================================
  // PERSONAL USAGE STATUS
  // ========================================

  const anomalyStatus =
    !ready

      ? "Still Learning"

      : unusualToday

      ? "Higher Than Usual"

      : "No Unusual Increase Detected";

  // ========================================
  // PERSONAL SUMMARY
  // ========================================

  if (ready && typical !== null) {

    insights.push(
      `The usual daily count is ${typical} ` +
      `presses on days with recorded use.`
    );

  }

  if (unusualToday) {

    patternAlerts.push({

      title: "Higher than usual",

      message:
        `${todayCount} presses were recorded ` +
        `today. The usual count is ${typical} ` +
        `on days with recorded use.`,

      type: "attention",

    });

    insights.push(
      "Today's recorded use is higher than usual."
    );

  }

  // ========================================
  // LEARNING PROGRESS
  // ========================================

  const baselineProgress = Math.min(
    100,
    Math.round(
      (history.length / 7) * 100
    )
  );

  if (!ready) {

    insights.push(
      "More records are needed to understand " +
      "the usual daily usage."
    );

  }

  // ========================================
  // PERSONAL ANALYSIS RESULT
  // ========================================

  const personalAnalysis = {

    baselineReady: ready,

    baselineProgress,

    activeDays: history.length,

    personalBaseline: typical,

    medianDeviation: mad,

    adaptiveThreshold: threshold,

    anomalyDetected: unusualToday,

    anomalyStatus,

  };

  // ========================================
  // FINAL RESULT
  // ========================================

  return {

    last7Days,

    previous7Days,

    last30Days,

    dailyAverage,

    todayCount,

    previousDailyAverage,

    percentageChange,

    weeklySummary,

    trend,

    insights,

    dailyCounts,

    patternAlerts,

    personalAnalysis,

    mlAnalysis: detectPatternML(
      usage,
      now
    ),

  };

}

// ==========================================
// SIMS-CLOUD ARTIFICIAL INTELLIGENCE
// ISOLATION FOREST
// ==========================================

export function detectPatternML(
  usage: UsageRecord[],
  now = Date.now()
) {

  // ========================================
  // PREPARE HISTORY
  // ========================================

  const days = Array.from(
    { length: 29 },
    (): number[] => []
  );

  const seen = new Set<number>();

  const local =
    now + MALAYSIA_OFFSET;

  for (const record of usage) {

    if (
      !record.activation_detected ||
      !record.used_at ||
      seen.has(record.id)
    ) {
      continue;
    }

    const timestamp =
      Date.parse(record.used_at) +
      MALAYSIA_OFFSET;

    if (!Number.isFinite(timestamp)) {
      continue;
    }

    const age =
      Math.floor(local / DAY) -
      Math.floor(timestamp / DAY);

    // Compare equivalent periods of each day

    if (
      age < 0 ||
      age > 28 ||
      timestamp % DAY > local % DAY
    ) {
      continue;
    }

    seen.add(record.id);

    days[age].push(
      (timestamp % DAY) / 60000
    );

  }

  // ========================================
  // AI FEATURES
  // ========================================

  function features(times: number[]) {

    times.sort((a, b) => a - b);

    let closePresses = 0;

    for (
      let i = 1;
      i < times.length;
      i++
    ) {

      if (
        times[i] - times[i - 1] <= 15
      ) {
        closePresses++;
      }

    }

    return [

      // Number of recorded presses

      times.length,

      // Consecutive presses within 15 minutes

      closePresses,

    ];

  }

  // ========================================
  // TRAINING RECORDS
  // ========================================

  const rows = days
    .slice(1)
    .filter((day) => day.length > 0)
    .map(features);

  const n = rows.length;

  const x = features(days[0]);

  const pending = (status: string) => ({

    status,

    n,

    score: null,

  });

  // ========================================
  // CHECK DATA AVAILABILITY
  // ========================================

  if (n < 14) {

    return pending(
      "Building ML baseline"
    );

  }

  if (!x[0]) {

    return pending(
      "No activity today"
    );

  }

  if (
    new Set(
      rows.map(
        (row) => row.join(",")
      )
    ).size < 3
  ) {

    return pending(
      "Insufficient pattern variety"
    );

  }

  // ========================================
  // REPRODUCIBLE RANDOM GENERATOR
  // ========================================

  let seed = 42;

  function random() {

    seed = (
      Math.imul(seed, 1664525) +
      1013904223
    ) >>> 0;

    return seed / 4294967296;

  }

  // ========================================
  // EXPECTED PATH LENGTH
  // ========================================

  const c = [0, 0];

  for (let i = 2; i <= n; i++) {

    c[i] = c[i - 1] + 2 / i;

  }

  // ========================================
  // BUILD ISOLATION TREES
  // ========================================

  function path(
    data: number[][],
    depth: number
  ): number {

    const m = data.length;

    if (
      m <= 1 ||
      depth >= Math.ceil(Math.log2(n))
    ) {

      return depth + c[m];

    }

    // Two features only

    const columns = [0, 1].filter(
      (column) =>
        data.some(
          (row) =>
            row[column] !== data[0][column]
        )
    );

    if (columns.length === 0) {

      return depth + c[m];

    }

    const selectedColumn =
      columns[
        Math.floor(
          random() * columns.length
        )
      ];

    const values =
      data.map(
        (row) => row[selectedColumn]
      );

    const minimum =
      Math.min(...values);

    const maximum =
      Math.max(...values);

    const cut =
      minimum +
      random() * (maximum - minimum);

    return path(

      data.filter(
        (row) =>
          (row[selectedColumn] <= cut) ===
          (x[selectedColumn] <= cut)
      ),

      depth + 1

    );

  }

  // ========================================
  // ISOLATION FOREST
  // ========================================

  const numberOfTrees = 128;

  let total = 0;

  for (
    let i = 0;
    i < numberOfTrees;
    i++
  ) {

    total += path(rows, 0);

  }

  // ========================================
  // INTERNAL AI SCORE
  // ========================================

  const score =
    2 ** (
      -total /
      (numberOfTrees * c[n])
    );

  // ========================================
  // AI RESULT
  // ========================================

  return {

    n,

    score,

    status:
      score >= 0.62
        ? "Unusual pattern"
        : "No ML flag",

  };

}