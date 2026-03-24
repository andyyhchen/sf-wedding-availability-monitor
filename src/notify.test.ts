import { test } from "node:test";
import assert from "node:assert/strict";
import { sendTestEmail } from "./notify.js";

test("sendTestEmail returns false when Resend env is incomplete", async () => {
  const keys = ["RESEND_API_KEY", "NOTIFY_EMAIL"] as const;
  const backup: Partial<Record<string, string>> = {};
  for (const k of keys) {
    const v = process.env[k];
    if (v !== undefined) backup[k] = v;
    delete process.env[k];
  }
  try {
    assert.equal(await sendTestEmail(), false);
  } finally {
    for (const k of keys) {
      if (backup[k] !== undefined) process.env[k] = backup[k];
    }
  }
});
