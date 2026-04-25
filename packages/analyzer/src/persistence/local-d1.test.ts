import assert from "node:assert/strict";
import test from "node:test";
import { chunkStatementGroupsForExecution, truncateSqlTextForStatementSafety } from "./local-d1.js";

test("chunkStatementGroupsForExecution keeps small statement groups together", () => {
  const statementGroups = [
    ["INSERT INTO a VALUES (1);"],
    ["INSERT INTO a VALUES (2);"],
    ["INSERT INTO a VALUES (3);"],
  ];

  const batches = chunkStatementGroupsForExecution(statementGroups, 1_000);

  assert.deepEqual(batches, [[
    "INSERT INTO a VALUES (1);",
    "INSERT INTO a VALUES (2);",
    "INSERT INTO a VALUES (3);",
  ]]);
});

test("chunkStatementGroupsForExecution splits before exceeding the byte ceiling", () => {
  const largeStatement = `INSERT INTO a VALUES ('${"x".repeat(180)}');`;
  const statementGroups = [
    [largeStatement],
    [largeStatement],
    [largeStatement],
  ];

  const batches = chunkStatementGroupsForExecution(statementGroups, 320);

  assert.equal(batches.length, 3);
  assert.deepEqual(batches[0], [largeStatement]);
  assert.deepEqual(batches[1], [largeStatement]);
  assert.deepEqual(batches[2], [largeStatement]);
});

test("truncateSqlTextForStatementSafety leaves short strings unchanged", () => {
  const value = "short text";

  assert.equal(truncateSqlTextForStatementSafety(value, 200), value);
});

test("truncateSqlTextForStatementSafety truncates long strings and appends a marker", () => {
  const value = "x".repeat(10_000);
  const truncated = truncateSqlTextForStatementSafety(value, 512);

  assert.ok(truncated);
  assert.notEqual(truncated, value);
  assert.match(truncated ?? "", /\[local D1 persistence truncated for statement-size safety\]$/);
  assert.ok(Buffer.byteLength(truncated ?? "", "utf8") <= 512);
});
