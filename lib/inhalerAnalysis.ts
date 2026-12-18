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
  };
}