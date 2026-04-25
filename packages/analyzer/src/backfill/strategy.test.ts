import assert from "node:assert/strict";
import test from "node:test";
import { parseBackfillStrategyOptions } from "./strategy.js";

test("parseBackfillStrategyOptions uses the provided default recent limit", () => {
  const strategy = parseBackfillStrategyOptions({
    defaultRecentLimit: 20,
  });

  assert.deepEqual(strategy, {
    mode: "recent-updated",
    limit: 20,
  });
});

test("parseBackfillStrategyOptions allows recent-updated with no limit", () => {
  const strategy = parseBackfillStrategyOptions({});

  assert.deepEqual(strategy, {
    mode: "recent-updated",
    limit: undefined,
  });
});

test("parseBackfillStrategyOptions parses merged-since-date mode", () => {
  const strategy = parseBackfillStrategyOptions({
    mode: "merged-since-date",
    mergedSinceDate: "2025-01-01",
    rawLimit: "50",
  });

  assert.deepEqual(strategy, {
    mode: "merged-since-date",
    mergedSinceDate: "2025-01-01",
    limit: 50,
  });
});

test("parseBackfillStrategyOptions parses PR number ranges", () => {
  const strategy = parseBackfillStrategyOptions({
    mode: "pr-number-range",
    prNumberStart: "14000",
    prNumberEnd: "14100",
  });

  assert.deepEqual(strategy, {
    mode: "pr-number-range",
    prNumberStart: 14000,
    prNumberEnd: 14100,
  });
});
