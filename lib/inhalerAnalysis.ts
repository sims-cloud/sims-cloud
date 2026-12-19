// ==========================================
// SIMS-CLOUD SMART PATTERN ANALYSIS
// ==========================================

export type UsageRecord = {
  id: number;
  used_at: string | null;
  activation_detected: boolean;
};

const DAY = 86400000;
const MALAYSIA_OFFSET = 8 * 60 * 60 * 1000;

export function analyzeInhalerUsage(
  usage: UsageRecord[],
  now = Date.now()
) {
  const today = Math.floor(
    (now + MALAYSIA_OFFSET) / DAY
  );

  let last7Days = 0;
  let previous7Days = 0;
  let nightUsage = 0;
  let last30Days = 0;

  const dailyCounts = Array<number>(30).fill(0);
  const nightCounts = Array<number>(30).fill(0);
  const seen = new Set<number>();

  for (const item of usage) {
    if (!item.activation_detected) continue;
    if (!item.used_at) continue;
    if (seen.has(item.id)) continue;

    const timestamp = Date.parse(item.used_at);

    if (!Number.isFinite(timestamp)) continue;
    if (timestamp > now) continue;

    seen.add(item.id);

    const localTime = timestamp + MALAYSIA_OFFSET;

    const usageDay = Math.floor(localTime / DAY);
    const daysAgo = today - usageDay;

    if (daysAgo < 0 || daysAgo >= 30) continue;

    const hour = new Date(localTime).getUTCHours();

    last30Days++;
    dailyCounts[daysAgo]++;
    if (hour >= 22 || hour < 6) {
  nightCounts[daysAgo]++;
}

    // LAST 7 DAYS
    if (daysAgo < 7) {
      last7Days++;

      // NIGHT-TIME USAGE
      if (hour >= 22 || hour < 6) {
        nightUsage++;
      }
    }

    // PREVIOUS 7 DAYS
    if (daysAgo >= 7 && daysAgo < 14) {
      previous7Days++;
    }
  }

  // ==========================================
  // DAILY AVERAGE
  // ==========================================

  const dailyAverage = Number(
    (last7Days / 7).toFixed(2)
  );

  // ==========================================
  // WEEKLY TREND
  // ==========================================

  const percentageChange =
    previous7Days > 0
      ? Number(
          (
            ((last7Days - previous7Days) /
              previous7Days) *
            100
          ).toFixed(1)
        )
      : null;

  let trend = "Insufficient baseline data";

  if (previous7Days > 0) {
    if (last7Days > previous7Days) {
      trend = "Increasing";
    } else if (last7Days < previous7Days) {
      trend = "Decreasing";
    } else {
      trend = "Stable";
    }
  }

  // ==========================================
  // AUTOMATIC INSIGHTS
  // ==========================================

  const insights: string[] = [];

  insights.push(
    `${last7Days} activations recorded in the last 7 days.`
  );

  if (percentageChange === null) {
    insights.push(
      "No previous-week activations available for percentage comparison."
    );
  } else if (percentageChange > 0) {
    insights.push(
      `Recorded activations increased by ${percentageChange}% compared with the previous 7 days.`
    );
  } else if (percentageChange < 0) {
    insights.push(
      `Recorded activations decreased by ${Math.abs(percentageChange)}% compared with the previous 7 days.`
    );
  } else {
    insights.push(
      "The rounded percentage change is 0%."
    );
  }

  if (nightUsage > 0) {
    insights.push(
      `${nightUsage} night-time activations recorded between 10 PM and 6 AM.`
    );
  } else {
    insights.push(
      "No night-time activations recorded in the last 7 days."
    );
  }
// ==========================================
// UNUSUAL USAGE DETECTION
// ==========================================

const patternAlerts: {
  title: string;
  message: string;
  type: "info" | "attention";
}[] = [];

const todayCount = dailyCounts[0];

const previousDays = dailyCounts.slice(1, 8);

const previousDailyAverage =
  previousDays.reduce((sum, count) => sum + count, 0) / 7;

const activeBaselineDays =
  previousDays.filter((count) => count > 0).length;

// ==========================================
// WEEKLY INCREASE DETECTION
// ==========================================

if (
  previous7Days > 0 &&
  last7Days >= previous7Days * 1.5
) {
  patternAlerts.push({
    title: "Increased Weekly Activity",
    message:
      `Recorded activations increased from ` +
      `${previous7Days} to ${last7Days} ` +
      `compared with the previous 7 days.`,
    type: "attention",
  });
}

// ==========================================
// NIGHT-TIME ACTIVITY
// ==========================================

if (nightUsage > 0) {
  patternAlerts.push({
    title: "Night-time Activity Detected",
    message:
      `${nightUsage} activations were recorded ` +
      `between 10 PM and 6 AM in the last 7 days.`,
    type: "info",
  });
}

// ==========================================
// DAILY SPIKE DETECTION
// ==========================================

if (
  activeBaselineDays >= 3 &&
  todayCount >= previousDailyAverage * 2 &&
  todayCount > Math.max(...previousDays)
) {
  patternAlerts.push({
    title: "Higher Activity Today",
    message:
      `${todayCount} activations recorded today. ` +
      `Your previous 7-day average was ` +
      `${previousDailyAverage.toFixed(2)} per day.`,
    type: "attention",
  });
}

// ==========================================
// INSUFFICIENT BASELINE
// ==========================================

if (previous7Days === 0 || activeBaselineDays < 3) {
  patternAlerts.push({
    title: "Building Your Usage Baseline",
    message:
      "More recorded activity is needed for " +
      "some pattern comparisons.",
    type: "info",
  });
}
// ==========================================
// PERSONALISED ANOMALY DETECTION
// ==========================================

// Previous 28 days excluding today.
// Only days with recorded activity are used.
const history = dailyCounts
  .slice(1, 29)
  .filter(n => n > 0);

const ready = history.length >= 7;

// ==========================================
// MEDIAN CALCULATION
// ==========================================

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);

  const mid = Math.floor(sorted.length / 2);

  return (
    sorted[mid] +
    sorted[Math.floor((sorted.length - 1) / 2)]
  ) / 2;
}

// ==========================================
// PERSONAL BASELINE
// ==========================================

const typical = ready
  ? median(history)
  : null;

// ==========================================
// MEDIAN ABSOLUTE DEVIATION
// ==========================================

const mad = typical === null
  ? null
  : median(
      history.map(n => Math.abs(n - typical))
    );

// ==========================================
// ADAPTIVE DETECTION THRESHOLD
// ==========================================

const threshold =
  typical === null || mad === null
    ? null
    : Math.ceil(
        typical + Math.max(2, 3 * mad)
      );

const unusualToday =
  threshold !== null &&
  todayCount >= threshold;

// ==========================================
// NIGHT PATTERN ANALYSIS
// ==========================================

const nightDays = (start: number) =>
  nightCounts
    .slice(start, start + 7)
    .filter(n => n > 0).length;

const recentNights = nightDays(0);

const priorWeeks = [7, 14, 21];

const nightReady = priorWeeks.every(start =>
  dailyCounts
    .slice(start, start + 7)
    .filter(n => n > 0).length >= 2
);

const usualNights = nightReady
  ? median(priorWeeks.map(nightDays))
  : null;

const nightChange =
  usualNights !== null &&
  recentNights >= usualNights + 2;

// ==========================================
// PERSONALISED PATTERN STATUS
// ==========================================

const anomalyStatus = !ready
  ? "Building Baseline"
  : unusualToday
  ? "Unusual Increase"
  : "No Unusual Increase Detected";

// ==========================================
// AUTOMATIC PERSONALISED INSIGHTS
// ==========================================

if (ready && typical !== null) {
  insights.push(
    `The personal baseline is ${typical} ` +
    `activations per active day, based on ` +
    `${history.length} active days in the ` +
    `previous 28 days.`
  );
}

if (unusualToday) {
  patternAlerts.push({
    title: "Unusual Personal Activity",
    message:
      `${todayCount} activations recorded today. ` +
      `The usual active-day baseline is ${typical}. ` +
      `The personalised detection threshold ` +
      `is ${threshold} activations.`,
    type: "attention",
  });

  insights.push(
    "Today's recorded activity is above " +
    "the personalised detection threshold " +
    "or has reached it."
  );
}

// ==========================================
// NIGHT PATTERN CHANGE ALERT
// ==========================================

if (nightChange) {
  patternAlerts.push({
    title: "Night-time Pattern Change",
    message:
      `Night-time activity was recorded on ` +
      `${recentNights} days in the last 7 days, ` +
      `compared with a usual weekly median ` +
      `of ${usualNights} days.`,
    type: "attention",
  });

  insights.push(
    "An increase in night-time activity " +
    "frequency has been detected."
  );
}

// ==========================================
// BASELINE PROGRESS
// ==========================================

const baselineProgress = Math.min(
  100,
  Math.round((history.length / 7) * 100)
);

if (!ready) {
  insights.push(
    `Personal baseline progress: ` +
    `${history.length} of 7 required active days.`
  );
}

// ==========================================
// PERSONALISED ANALYSIS RESULT
// ==========================================

const personalAnalysis = {
  baselineReady: ready,
  baselineProgress,
  activeDays: history.length,
  personalBaseline: typical,
  medianDeviation: mad,
  adaptiveThreshold: threshold,
  anomalyDetected: unusualToday,
  anomalyStatus,
  nightBaselineReady: nightReady,
  recentNightDays: recentNights,
  usualNightDays: usualNights,
  nightPatternChanged: nightChange,
};
 // ==========================================
  // RETURN ANALYSIS
  // ==========================================

  return {
    last7Days,
    previous7Days,
    last30Days,
    dailyAverage,
    nightUsage,
    percentageChange,
    trend,
    insights,
    dailyCounts,
    patternAlerts,
    todayCount,
    previousDailyAverage,
    nightCounts,
    personalAnalysis,
    mlAnalysis: detectPatternML(usage, now),
  };
}

// ==========================================
// SIMS-CLOUD MACHINE LEARNING
// ISOLATION FOREST
// ==========================================

export function detectPatternML(
  usage: UsageRecord[],
  now = Date.now()
) {

  // ==========================================
  // PREPARE HISTORICAL DATA
  // ==========================================

  const days = Array.from(
    { length: 29 },
    (): number[] => []
  );

  const seen = new Set<number>();

  const local = now + MALAYSIA_OFFSET;

  for (const r of usage) {

    if (
      !r.activation_detected ||
      !r.used_at ||
      seen.has(r.id)
    ) continue;

    const t =
      Date.parse(r.used_at) + MALAYSIA_OFFSET;

    const age =
      Math.floor(local / DAY) -
      Math.floor(t / DAY);

    // Compare equivalent time periods
    if (
      !Number.isFinite(t) ||
      age < 0 ||
      age > 28 ||
      t % DAY > local % DAY
    ) continue;

    seen.add(r.id);

    days[age].push((t % DAY) / 60000);
  }

  // ==========================================
  // FEATURE EXTRACTION
  // ==========================================

  function features(times: number[]) {

    times.sort((a, b) => a - b);

    let close = 0;

    for (let i = 1; i < times.length; i++) {

      if (times[i] - times[i - 1] <= 15) {
        close++;
      }
    }

    return [
      times.length,

      times.filter(
        t => t < 360 || t >= 1320
      ).length,

      close,
    ];
  }

  // ==========================================
  // TRAINING DATA
  // ==========================================

  const rows = days
    .slice(1)
    .filter(d => d.length)
    .map(features);

  const n = rows.length;

  const x = features(days[0]);

  const pending = (status: string) => ({
    status,
    n,
    score: null,
  });

  // ==========================================
  // CHECK DATA READINESS
  // ==========================================

  if (n < 14) {
    return pending("Building ML baseline");
  }

  if (!x[0]) {
    return pending("No activity today");
  }

  if (
    new Set(
      rows.map(r => r.join(","))
    ).size < 3
  ) {
    return pending(
      "Insufficient pattern variety"
    );
  }

  // ==========================================
  // REPRODUCIBLE RANDOM GENERATOR
  // ==========================================

  let seed = 42;

  function random() {

    seed = (
      Math.imul(seed, 1664525) +
      1013904223
    ) >>> 0;

    return seed / 4294967296;
  }

  // ==========================================
  // EXPECTED PATH LENGTH
  // ==========================================

  const c = [0, 0];

  for (let i = 2; i <= n; i++) {
    c[i] = c[i - 1] + 2 / i;
  }

  // ==========================================
  // ISOLATION TREE
  // ==========================================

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

    const cols = [0, 1, 2].filter(
      j => data.some(
        r => r[j] !== data[0][j]
      )
    );

    if (!cols.length) {
      return depth + c[m];
    }

    const j = cols[
      Math.floor(random() * cols.length)
    ];

    const v = data.map(r => r[j]);

    const low = Math.min(...v);

    const cut =
      low +
      random() * (Math.max(...v) - low);

    return path(
      data.filter(
        r => (r[j] <= cut) === (x[j] <= cut)
      ),
      depth + 1
    );
  }

  // ==========================================
  // ISOLATION FOREST - 128 TREES
  // ==========================================

  let total = 0;

  for (let i = 0; i < 128; i++) {
    total += path(rows, 0);
  }

  // ==========================================
  // ANOMALY SCORE
  // ==========================================

  const score =
    2 ** (-total / (128 * c[n]));

  return {
    n,
    score,

    status:
      score >= 0.62
        ? "Unusual pattern"
        : "No ML flag",
  };
}
