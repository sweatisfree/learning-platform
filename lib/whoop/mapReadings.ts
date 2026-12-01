import type { WhoopRecovery, WhoopSleep, WhoopStageSummary } from "@/lib/whoop/types";

// One row per date, in the shape upsertWebhookHealthReadings already writes.
// Pure: no Supabase import, so it is testable on plain objects.
export interface WhoopDailyReading {
  recordedDate: string; // YYYY-MM-DD, local to the user
  restingHeartRate: number | null;
  hrv: number | null;
  sleepHours: number | null;
  respiratoryRate: number | null;
}

/**
 * Milliseconds actually spent asleep.
 *
 * WHOOP publishes no total-asleep field, so this has to be derived, and the
 * two obvious derivations disagree. In the spec's own sample, the sleep stages
 * sum to 27,415,794 ms while in-bed minus awake comes to 28,869,228 ms — a gap
 * of about 24 minutes that `total_no_data_time_milli` (zero there) does not
 * explain.
 *
 * We sum the stages. Light, slow-wave and REM are unambiguously sleep; the
 * unaccounted remainder is not, and counting it would quietly inflate everyone's
 * sleep baseline. This is a judgement, not a published definition, which is why
 * it lives in one named function rather than inline.
 */
export function timeAsleepMs(stages: WhoopStageSummary): number {
  return (
    stages.total_light_sleep_time_milli +
    stages.total_slow_wave_sleep_time_milli +
    stages.total_rem_sleep_time_milli
  );
}

const MS_PER_HOUR = 3_600_000;

/**
 * The calendar date a sleep ended, in the user's own timezone.
 *
 * WHOOP reports `end` in UTC with the local offset in a separate field. A night
 * that ends 02:25 UTC is the previous evening in Chicago, so using the UTC date
 * would file a whole night's sleep against the wrong day for anyone west of
 * Greenwich. The date we want is the morning they woke up.
 *
 * Returns null for an offset we cannot parse, rather than silently defaulting
 * to UTC and misdating the reading.
 */
export function localWakeDate(endUtc: string, timezoneOffset: string): string | null {
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(timezoneOffset.trim());
  if (!match) return null;

  const sign = match[1] === "-" ? -1 : 1;
  const offsetMinutes = sign * (Number(match[2]) * 60 + Number(match[3]));

  const endMs = Date.parse(endUtc);
  if (Number.isNaN(endMs)) return null;

  // Shift the instant by the offset, then read its UTC parts: those are the
  // local wall-clock parts of the original instant.
  return new Date(endMs + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

function isUsableSleep(sleep: WhoopSleep): boolean {
  // Naps are excluded on purpose. The engine compares a night against the
  // person's own nightly baseline, and folding an afternoon nap in as a second
  // "sleep" for the same date would corrupt both the duration and the date.
  return sleep.score_state === "SCORED" && !sleep.nap && sleep.score != null;
}

/**
 * Turns WHOOP's two collections into one reading per day.
 *
 * Both are needed together. Sleep supplies duration, respiratory rate and the
 * only reliable date; Recovery supplies resting heart rate and HRV but carries
 * no date at all, only the id of the sleep it followed. A recovery whose sleep
 * is absent from this batch is dropped rather than guessed at.
 *
 * Where several sleeps somehow share a date, the later one wins — it is the
 * more recent measurement of that morning.
 */
export function mapWhoopReadings(
  sleeps: readonly WhoopSleep[],
  recoveries: readonly WhoopRecovery[],
): WhoopDailyReading[] {
  const dateBySleepId = new Map<string, string>();
  const byDate = new Map<string, WhoopDailyReading>();

  const ordered = [...sleeps].sort((a, b) => a.end.localeCompare(b.end));

  for (const sleep of ordered) {
    if (!isUsableSleep(sleep)) continue;
    const recordedDate = localWakeDate(sleep.end, sleep.timezone_offset);
    if (recordedDate == null) continue;

    dateBySleepId.set(sleep.id, recordedDate);
    byDate.set(recordedDate, {
      recordedDate,
      restingHeartRate: null,
      hrv: null,
      sleepHours: timeAsleepMs(sleep.score!.stage_summary) / MS_PER_HOUR,
      respiratoryRate: sleep.score!.respiratory_rate ?? null,
    });
  }

  for (const recovery of recoveries) {
    if (recovery.score_state !== "SCORED" || recovery.score == null) continue;
    const recordedDate = dateBySleepId.get(recovery.sleep_id);
    if (recordedDate == null) continue;

    const entry = byDate.get(recordedDate);
    if (entry == null) continue;
    entry.restingHeartRate = recovery.score.resting_heart_rate;
    entry.hrv = recovery.score.hrv_rmssd_milli;
  }

  return Array.from(byDate.values()).sort((a, b) =>
    a.recordedDate.localeCompare(b.recordedDate),
  );
}
