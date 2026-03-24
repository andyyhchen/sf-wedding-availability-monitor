import "dotenv/config";
import cron from "node-cron";
import fs from "fs";
import { CONFIG } from "./config.js";
import { checkAvailability } from "./monitor.js";
import { sendScheduleDigestEmail, type CheckResult } from "./notify.js";
import { exitWhenTargetBookable } from "./exit-after-bookable.js";

interface StateFile {
  lastNotified: string | null;
  lastCheck: string | null;
  lastResult: string | null;
  lastFurthestDate: string | null;
}

interface ChangeLogEntry {
  detectedAt: string;
  detectedAtPacific: string;
  previousFurthest: string | null;
  newFurthest: string | null;
  targetAvailable: boolean;
}

function loadState(): StateFile {
  try {
    const raw = fs.readFileSync(CONFIG.STATE_FILE, "utf-8");
    return JSON.parse(raw);
  } catch {
    return { lastNotified: null, lastCheck: null, lastResult: null, lastFurthestDate: null };
  }
}

function saveState(state: StateFile): void {
  fs.writeFileSync(CONFIG.STATE_FILE, JSON.stringify(state, null, 2));
}

function appendChangeLog(entry: ChangeLogEntry): void {
  let log: ChangeLogEntry[] = [];
  try {
    const raw = fs.readFileSync(CONFIG.CHANGE_LOG_FILE, "utf-8");
    log = JSON.parse(raw);
  } catch {
    // file doesn't exist yet
  }
  log.push(entry);
  fs.writeFileSync(CONFIG.CHANGE_LOG_FILE, JSON.stringify(log, null, 2));
}

function pacificTime(date: Date): string {
  return date.toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    dateStyle: "full",
    timeStyle: "long",
  });
}

/** YYYY-MM-DD in America/Los_Angeles (for same-day notification dedupe). */
function todayPacific(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(new Date());
}

function targetLabel(): string {
  const { month, day, year } = CONFIG.TARGET_DATE;
  return `${month}/${day}/${year}`;
}

async function runCheck(): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  console.log(`\n${"=".repeat(60)}`);
  console.log(`[${nowIso}] Starting availability check...`);
  console.log(`[${pacificTime(now)}] (Pacific)`);

  const state = loadState();
  let result: CheckResult;

  for (let attempt = 0; attempt <= CONFIG.MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      console.log(`[retry] Attempt ${attempt + 1}/${CONFIG.MAX_RETRIES + 1}...`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
    result = await checkAvailability();

    if (!result.error) break;
    console.log(`[retry] Check failed: ${result.error}`);
  }

  state.lastCheck = nowIso;
  state.lastResult = result!.available ? "available" : result!.error || "not_available";

  const newFurthest = result!.furthestDate || null;
  const prevFurthest = state.lastFurthestDate;

  if (newFurthest && newFurthest !== prevFurthest) {
    const entry: ChangeLogEntry = {
      detectedAt: nowIso,
      detectedAtPacific: pacificTime(now),
      previousFurthest: prevFurthest,
      newFurthest,
      targetAvailable: result!.available,
    };
    appendChangeLog(entry);
    console.log(`[CHANGE] Calendar boundary moved: ${prevFurthest || "unknown"} -> ${newFurthest}`);
    console.log(`[CHANGE] Detected at: ${pacificTime(now)}`);
  } else {
    console.log(`[monitor] Furthest date unchanged: ${newFurthest || "unknown"}`);
  }

  const pacificDay = todayPacific();

  const boundaryOpened =
    prevFurthest !== null &&
    newFurthest !== null &&
    newFurthest !== prevFurthest;

  const hasNews =
    boundaryOpened ||
    result!.available;

  if (hasNews && state.lastNotified !== pacificDay) {
    try {
      const sent = await sendScheduleDigestEmail({
        boundaryOpened,
        previousFurthest: prevFurthest,
        newFurthest,
        targetLabel: targetLabel(),
        targetAvailable: result!.available,
      });
      if (sent) {
        state.lastNotified = pacificDay;
        console.log("[main] Digest email sent successfully");
      }
    } catch (err) {
      console.error("[main] Failed to send email:", err);
    }
  } else if (hasNews) {
    console.log("[main] Already notified today (Pacific), skipping email");
  }

  state.lastFurthestDate = newFurthest;

  saveState(state);
  console.log(`[${new Date().toISOString()}] Check complete.\n`);

  exitWhenTargetBookable(
    result!.available,
    CONFIG.TARGET_DATE_RAW,
    targetLabel(),
    (code) => process.exit(code),
  );
}

const isOnce = process.argv.includes("--once");

if (isOnce) {
  console.log("[main] Running one-time check...");
  runCheck()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[main] Fatal:", err);
      process.exit(1);
    });
} else {
  console.log(
    `[main] Cron (Pacific): ${CONFIG.CRON_SCHEDULES.join(", ")} (${CONFIG.CRON_TIMEZONE})`,
  );
  console.log(`[main] Monitoring ${CONFIG.TARGET_DATE_RAW} (${targetLabel()})`);

  for (const expression of CONFIG.CRON_SCHEDULES) {
    cron.schedule(
      expression,
      () => {
        runCheck().catch(console.error);
      },
      { timezone: CONFIG.CRON_TIMEZONE },
    );
  }

  console.log("[main] Scheduler running (no run on startup — next slot per cron). Press Ctrl+C to stop.");
}
