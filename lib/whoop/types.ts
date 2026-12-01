// Subset of WHOOP's v2 API shapes — only the fields Thríamvos reads. Taken
// from the published OpenAPI spec at
// https://api.prod.whoop.com/developer/doc/openapi.json
//
// Anything marked UNVERIFIED was read from documentation rather than a live
// payload. Check it against real data before trusting it, and update this
// comment when you have.

// WHOOP scores asynchronously, so a record can exist before its score does.
// Only SCORED records carry a usable `score` object.
export type WhoopScoreState = "SCORED" | "PENDING_SCORE" | "UNSCORABLE";

export interface WhoopRecoveryScore {
  // True while WHOOP is still establishing its own baseline for this user.
  // We keep the reading regardless: our baselines are our own, built from the
  // person's history in this app, so WHOOP's calibration state doesn't apply.
  user_calibrating: boolean;
  recovery_score: number;
  resting_heart_rate: number; // bpm (unit not stated in the spec)
  hrv_rmssd_milli: number; // ms. rMSSD, NOT Apple's SDNN — see HrvMethod.
  spo2_percentage?: number;
  skin_temp_celsius?: number;
}

// Recovery carries no date of its own: only cycle_id, sleep_id and the times
// the record was written. The day a recovery belongs to has to come from the
// sleep it followed, which is why mapping needs both collections.
export interface WhoopRecovery {
  cycle_id: number;
  sleep_id: string;
  created_at: string;
  updated_at: string;
  score_state: WhoopScoreState;
  score?: WhoopRecoveryScore;
}

// All durations are integer milliseconds. There is deliberately no
// "total asleep" field in the API; see timeAsleepMs in ./mapReadings.
export interface WhoopStageSummary {
  total_in_bed_time_milli: number;
  total_awake_time_milli: number;
  total_no_data_time_milli: number;
  total_light_sleep_time_milli: number;
  total_slow_wave_sleep_time_milli: number;
  total_rem_sleep_time_milli: number;
  sleep_cycle_count: number;
  disturbance_count: number;
}

export interface WhoopSleepScore {
  stage_summary: WhoopStageSummary;
  respiratory_rate?: number; // breaths per minute (unit not stated in the spec)
  sleep_performance_percentage?: number;
  sleep_efficiency_percentage?: number;
}

export interface WhoopSleep {
  id: string;
  cycle_id: number;
  start: string; // RFC 3339, UTC
  end: string; // RFC 3339, UTC
  // Local offset at the time of the sleep, e.g. "-05:00". Needed to work out
  // which calendar day the person actually woke up on.
  timezone_offset: string;
  nap: boolean;
  score_state: WhoopScoreState;
  score?: WhoopSleepScore;
}

export interface WhoopBodyMeasurement {
  height_meter: number;
  weight_kilogram: number;
  max_heart_rate: number; // bpm. Feeds TRIMP, which otherwise needs it typed in.
}

// List endpoints page with `limit` (max 25) and `nextToken`, and return
// `next_token` until there are no more pages.
export interface WhoopPage<T> {
  records: T[];
  next_token?: string;
}
