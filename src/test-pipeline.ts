/**
 * Runs the full pipeline: Playwright check against the live scheduler, then emails you a report.
 *
 * Requires .env: TARGET_DATE, RESEND_API_KEY, NOTIFY_EMAIL
 *
 *   npm run test:pipeline
 */
import "dotenv/config";
import { CONFIG } from "./config.js";
import { checkAvailability } from "./monitor.js";
import { sendPipelineReportEmail } from "./notify.js";

function targetLabel(): string {
  const { month, day, year } = CONFIG.TARGET_DATE;
  return `${month}/${day}/${year}`;
}

async function main() {
  console.log(`[test-pipeline] Target ${CONFIG.TARGET_DATE_RAW} (${targetLabel()})`);
  console.log("[test-pipeline] Running browser check...");

  const result = await checkAvailability({ headless: true });

  console.log("[test-pipeline] Check done:", {
    available: result.available,
    furthestDate: result.furthestDate,
    error: result.error,
  });

  const sent = await sendPipelineReportEmail(
    result,
    targetLabel(),
    CONFIG.TARGET_DATE_RAW,
  );

  if (!sent) {
    process.exit(1);
  }
  console.log("[test-pipeline] Done.");
}

main().catch((err) => {
  console.error("[test-pipeline] Failed:", err);
  process.exit(1);
});
