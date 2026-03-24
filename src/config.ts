const CRON_TIMEZONE = "America/Los_Angeles";

export interface TargetDate {
  month: number;
  day: number;
  year: number;
}

function targetDateFromCliOrEnv(): string {
  const cli = process.argv.find((a) => a.startsWith("--date="))?.slice("--date=".length);
  if (cli?.trim()) return cli.trim();
  const env = process.env.TARGET_DATE?.trim();
  if (env) return env;
  throw new Error(
    "TARGET_DATE is required (YYYY-MM-DD). Set it in .env or pass --date=YYYY-MM-DD for one-off runs.",
  );
}

function parseTargetDate(raw: string): TargetDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) {
    throw new Error(
      `TARGET_DATE must be YYYY-MM-DD, got: "${raw}"`,
    );
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`TARGET_DATE has invalid month/day: "${raw}"`);
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new Error(`TARGET_DATE is not a valid calendar date: "${raw}"`);
  }
  return { month, day, year };
}

const TARGET_DATE_RAW = targetDateFromCliOrEnv();

export const CONFIG = {
  TARGET_DATE: parseTargetDate(TARGET_DATE_RAW),
  TARGET_DATE_RAW,
  SCHEDULER_URL:
    "https://countyclerk.sfgov.org/SchedulerOnline/en/Home/SchedulerReservation",
  LANDING_URL: "https://countyclerk.sfgov.org/SchedulerOnline/en/",
  CRON_TIMEZONE,
  /** Daily check at 9:05 AM Pacific */
  CRON_SCHEDULES: ["5 9 * * *"] as const,
  SERVICE_BUTTON_TEXT: "Schedule a Marriage License and Ceremony Appointment",
  NEXT_BUTTON_TEXT: "Next",
  STATE_FILE: "last-state.json",
  CHANGE_LOG_FILE: "change-log.json",
  PAGE_TIMEOUT_MS: 30_000,
  NAVIGATION_TIMEOUT_MS: 60_000,
  MAX_RETRIES: 2,
};
