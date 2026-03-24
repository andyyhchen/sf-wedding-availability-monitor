/**
 * Send a test email via Resend. Requires RESEND_API_KEY and NOTIFY_EMAIL in .env.
 * https://resend.com/docs/send-with-node
 *
 *   npm run test:email
 */
import "dotenv/config";
import { sendTestEmail } from "./notify.js";

async function main() {
  const ok = await sendTestEmail();
  if (!ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("test:email failed:", err);
  process.exit(1);
});
