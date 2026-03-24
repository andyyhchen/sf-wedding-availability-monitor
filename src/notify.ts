import { Resend } from "resend";

export interface CheckResult {
  available: boolean;
  services: string[];
  error?: string;
  furthestDate?: string;
}

function pacificTimestamp(): string {
  return new Date().toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    dateStyle: "full",
    timeStyle: "long",
  });
}

function resendConfig(): { apiKey: string; to: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = process.env.NOTIFY_EMAIL?.trim();
  if (!apiKey || !to) return null;
  const from =
    process.env.RESEND_FROM?.trim() || "SF Clerk Monitor <onboarding@resend.dev>";
  return { apiKey, to, from };
}

export interface ScheduleDigestInput {
  /** Calendar advanced to a new last bookable day (requires previous baseline). */
  boundaryOpened: boolean;
  previousFurthest: string | null;
  newFurthest: string | null;
  targetLabel: string;
  targetAvailable: boolean;
}

/** True when your target is bookable, or the new last day equals your target date. */
function isDigestUrgent(input: ScheduleDigestInput): boolean {
  if (input.targetAvailable) return true;
  if (
    input.boundaryOpened &&
    input.newFurthest &&
    input.newFurthest === input.targetLabel
  ) {
    return true;
  }
  return false;
}

/**
 * One email per run when the calendar opens a new last day and/or your target date is bookable.
 * Returns false if env incomplete or nothing to report.
 */
export async function sendScheduleDigestEmail(
  input: ScheduleDigestInput,
): Promise<boolean> {
  const cfg = resendConfig();
  if (!cfg) {
    console.error(
      "[notify] Missing RESEND_API_KEY or NOTIFY_EMAIL. Skipping email.",
    );
    return false;
  }

  const parts: string[] = [];
  if (
    input.boundaryOpened &&
    input.previousFurthest &&
    input.newFurthest
  ) {
    parts.push(
      `<p><strong>New last bookable day:</strong> ${input.newFurthest} (previously ${input.previousFurthest})</p>`,
    );
  }
  if (input.targetAvailable) {
    parts.push(
      `<p><strong>Your target date ${input.targetLabel}</strong> shows as bookable.</p>`,
    );
  }

  if (parts.length === 0) {
    return false;
  }

  const bookUrl = "https://countyclerk.sfgov.org/SchedulerOnline/en/";
  const resend = new Resend(cfg.apiKey);

  let subject = "SF County Clerk: scheduler update";
  if (input.boundaryOpened && input.newFurthest) {
    subject = `SF County Clerk: new date opened (${input.newFurthest})`;
  } else if (input.targetAvailable) {
    subject = `SF County Clerk: ${input.targetLabel} is available`;
  }

  const tag = isDigestUrgent(input) ? "[URGENT]" : "[UPDATE]";
  subject = `${tag} ${subject}`;

  const { error } = await resend.emails.send({
    from: cfg.from,
    to: [cfg.to],
    subject,
    html: `
      ${parts.join("\n")}
      <p>Detected: ${pacificTimestamp()} (Pacific)</p>
      <p><a href="${bookUrl}">Open booking site</a></p>
    `,
  });

  if (error) {
    throw new Error(`Resend: ${error.message}`);
  }

  console.log(`[notify] Digest email sent to ${cfg.to}`);
  return true;
}

/** One-off test. Returns false if env incomplete; throws on API error. */
export async function sendTestEmail(): Promise<boolean> {
  const cfg = resendConfig();
  if (!cfg) {
    console.error("[notify] Missing RESEND_API_KEY or NOTIFY_EMAIL.");
    return false;
  }

  const resend = new Resend(cfg.apiKey);
  const { error } = await resend.emails.send({
    from: cfg.from,
    to: [cfg.to],
    subject: "SF Clerk monitor: test email",
    html: `<p>Test at ${pacificTimestamp()} PT.</p>`,
  });

  if (error) {
    throw new Error(`Resend: ${error.message}`);
  }

  console.log(`[notify] Test email sent to ${cfg.to}`);
  return true;
}

/**
 * Full pipeline test: email a snapshot of the last check (monitor + Resend).
 * Always sends when env is configured (unlike production digest).
 */
export async function sendPipelineReportEmail(
  result: CheckResult,
  targetLabel: string,
  targetDateRaw: string,
): Promise<boolean> {
  const cfg = resendConfig();
  if (!cfg) {
    console.error(
      "[notify] Missing RESEND_API_KEY or NOTIFY_EMAIL. Skipping email.",
    );
    return false;
  }

  const bookUrl = "https://countyclerk.sfgov.org/SchedulerOnline/en/";
  const resend = new Resend(cfg.apiKey);

  const lines = [
    `<p><strong>Pipeline test</strong> — full scrape + email path.</p>`,
    `<p><strong>Target (${targetDateRaw}):</strong> ${targetLabel}</p>`,
    `<p><strong>Target bookable:</strong> ${result.available ? "yes" : "no"}</p>`,
    `<p><strong>Last bookable day on calendar:</strong> ${result.furthestDate ?? "unknown"}</p>`,
    result.error
      ? `<p><strong>Error:</strong> ${escapeHtml(result.error)}</p>`
      : "",
    `<p><strong>Run time:</strong> ${pacificTimestamp()} (Pacific)</p>`,
    `<p><a href="${bookUrl}">Open booking site</a></p>`,
  ]
    .filter(Boolean)
    .join("\n");

  const urgent =
    result.available ||
    (result.furthestDate != null && result.furthestDate === targetLabel);
  const tag = urgent ? "[URGENT]" : "[UPDATE]";

  const { error } = await resend.emails.send({
    from: cfg.from,
    to: [cfg.to],
    subject: `${tag} SF Clerk monitor: pipeline test (${result.error ? "error" : "ok"})`,
    html: lines,
  });

  if (error) {
    throw new Error(`Resend: ${error.message}`);
  }

  console.log(`[notify] Pipeline report email sent to ${cfg.to}`);
  return true;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
