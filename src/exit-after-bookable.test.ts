import { test } from "node:test";
import assert from "node:assert/strict";
import { exitWhenTargetBookable } from "./exit-after-bookable.js";

test("does not exit when target is not bookable", () => {
  let exitCode: number | undefined;
  exitWhenTargetBookable(
    false,
    "2026-06-05",
    "6/5/2026",
    (code) => {
      exitCode = code;
    },
  );
  assert.equal(exitCode, undefined);
});

test("calls exit with 0 when target is bookable (stop monitor)", () => {
  let exitCode: number | undefined;
  exitWhenTargetBookable(
    true,
    "2026-06-05",
    "6/5/2026",
    (code) => {
      exitCode = code;
    },
  );
  assert.equal(exitCode, 0);
});
