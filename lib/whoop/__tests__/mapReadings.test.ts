import { describe, it, expect } from "vitest";
import { localWakeDate, mapWhoopReadings, timeAsleepMs } from "@/lib/whoop/mapReadings";
import type { WhoopRecovery, WhoopSleep, WhoopStageSummary } from "@/lib/whoop/types";

const HOUR = 3_600_000;

function stages(partial: Partial<WhoopStageSummary> = {}): WhoopStageSummary {
  return {
    total_in_bed_time_milli: 8 * HOUR,
    total_awake_time_milli: 1 * HOUR,
    total_no_data_time_milli: 0,
    total_light_sleep_time_milli: 4 * HOUR,
    total_slow_wave_sleep_time_milli: 2 * HOUR,
    total_rem_sleep_time_milli: 1 * HOUR,
    sleep_cycle_count: 5,
    disturbance_count: 3,
    ...partial,
  };
}

function sleep(partial: Partial<WhoopSleep> & { id: string }): WhoopSleep {
  return {
    cycle_id: 1,
    start: "2026-11-23T04:00:00.000Z",
    end: "2026-11-23T12:00:00.000Z",
    timezone_offset: "-05:00",
    nap: false,
    score_state: "SCORED",
    score: { stage_summary: stages(), respiratory_rate: 16.1 },
    ...partial,
  };
}

function recovery(partial: Partial<WhoopRecovery> & { sleep_id: string }): WhoopRecovery {
  return {
    cycle_id: 1,
    created_at: "2026-11-23T12:05:00.000Z",
    updated_at: "2026-11-23T12:05:00.000Z",
    score_state: "SCORED",
    score: {
      user_calibrating: false,
      recovery_score: 72,
      resting_heart_rate: 52,
      hrv_rmssd_milli: 61.5,
    },
    ...partial,
  };
}

describe("timeAsleepMs", () => {
  it("sums the three sleep stages", () => {
    expect(timeAsleepMs(stages())).toBe(7 * HOUR);
  });

  // The spec's own sample does not reconcile: stages sum to less than in-bed
  // minus awake. We take the stages, so the unexplained remainder is excluded
  // rather than counted as sleep.
  it("excludes time that is in bed but in no sleep stage", () => {
    const summary = stages({ total_in_bed_time_milli: 9 * HOUR });

    expect(timeAsleepMs(summary)).toBe(7 * HOUR);
    expect(timeAsleepMs(summary)).toBeLessThan(
      summary.total_in_bed_time_milli - summary.total_awake_time_milli,
    );
  });
});

describe("localWakeDate", () => {
  // The case that makes this function necessary: 02:25 UTC is still the
  // previous evening in Chicago, so the UTC date is the wrong day.
  it("uses the local day, not the UTC day", () => {
    expect(localWakeDate("2026-11-24T02:25:44.774Z", "-05:00")).toBe("2026-11-23");
  });

  it("handles positive offsets", () => {
    expect(localWakeDate("2026-11-23T22:30:00.000Z", "+02:00")).toBe("2026-11-24");
  });

  it("handles half-hour offsets", () => {
    expect(localWakeDate("2026-11-23T18:45:00.000Z", "+05:30")).toBe("2026-11-24");
  });

  it("returns null rather than defaulting to UTC when the offset is unparseable", () => {
    expect(localWakeDate("2026-11-23T12:00:00.000Z", "banana")).toBeNull();
    expect(localWakeDate("not a date", "-05:00")).toBeNull();
  });
});

describe("mapWhoopReadings", () => {
  it("joins a recovery to its sleep and produces one reading", () => {
    const result = mapWhoopReadings([sleep({ id: "s1" })], [recovery({ sleep_id: "s1" })]);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      recordedDate: "2026-11-23",
      restingHeartRate: 52,
      hrv: 61.5,
      sleepHours: 7,
      respiratoryRate: 16.1,
    });
  });

  // Recovery carries no date of its own, only sleep_id. Without the sleep
  // there is nothing to date it against, and guessing would file it wrongly.
  it("drops a recovery whose sleep is not in the batch", () => {
    const result = mapWhoopReadings([sleep({ id: "s1" })], [recovery({ sleep_id: "missing" })]);

    expect(result).toHaveLength(1);
    expect(result[0].restingHeartRate).toBeNull();
    expect(result[0].hrv).toBeNull();
  });

  it("keeps a sleep that has no matching recovery", () => {
    const result = mapWhoopReadings([sleep({ id: "s1" })], []);

    expect(result[0].sleepHours).toBe(7);
    expect(result[0].hrv).toBeNull();
  });

  it("excludes naps, which would otherwise overwrite the night", () => {
    const result = mapWhoopReadings(
      [
        sleep({ id: "night" }),
        sleep({ id: "nap", nap: true, end: "2026-11-23T20:00:00.000Z" }),
      ],
      [],
    );

    expect(result).toHaveLength(1);
    expect(result[0].sleepHours).toBe(7);
  });

  it("ignores records WHOOP has not finished scoring", () => {
    const pending = mapWhoopReadings(
      [sleep({ id: "s1", score_state: "PENDING_SCORE", score: undefined })],
      [recovery({ sleep_id: "s1" })],
    );
    expect(pending).toHaveLength(0);

    const unscorable = mapWhoopReadings(
      [sleep({ id: "s1" })],
      [recovery({ sleep_id: "s1", score_state: "UNSCORABLE", score: undefined })],
    );
    expect(unscorable[0].hrv).toBeNull();
    expect(unscorable[0].sleepHours).toBe(7);
  });

  // WHOOP is still building its own baseline, but ours is independent of
  // theirs, so the reading is still usable.
  it("keeps readings taken while WHOOP is still calibrating", () => {
    const calibrating = recovery({ sleep_id: "s1" });
    calibrating.score!.user_calibrating = true;

    expect(mapWhoopReadings([sleep({ id: "s1" })], [calibrating])[0].hrv).toBe(61.5);
  });

  it("tolerates a missing respiratory rate", () => {
    const withoutRr = sleep({ id: "s1" });
    withoutRr.score!.respiratory_rate = undefined;

    expect(mapWhoopReadings([withoutRr], [])[0].respiratoryRate).toBeNull();
  });

  it("returns dates in ascending order", () => {
    const result = mapWhoopReadings(
      [
        sleep({ id: "b", end: "2026-11-25T12:00:00.000Z" }),
        sleep({ id: "a", end: "2026-11-23T12:00:00.000Z" }),
        sleep({ id: "c", end: "2026-11-24T12:00:00.000Z" }),
      ],
      [],
    );

    expect(result.map((r) => r.recordedDate)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25"]);
  });

  it("returns nothing for empty input", () => {
    expect(mapWhoopReadings([], [])).toEqual([]);
  });
});
