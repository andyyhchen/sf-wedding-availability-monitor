/**
 * Local headed test. Uses TARGET_DATE from .env or pass --date=YYYY-MM-DD:
 *   npm run test:local -- --date=2026-06-05
 */
import "dotenv/config";
import { CONFIG } from "./config.js";
import { checkAvailability } from "./monitor.js";

async function main() {
  console.log(`=== LOCAL TEST (target ${CONFIG.TARGET_DATE_RAW}) ===\n`);

  const result = await checkAvailability({ headless: false });

  console.log(`  Available:      ${result.available ? "YES" : "no"}`);
  console.log(`  Furthest date:  ${result.furthestDate || "unknown"}`);
  console.log(`  Error:          ${result.error || "(none)"}`);
  console.log("\n=== DONE ===");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
