import test from "node:test";
import assert from "node:assert/strict";
import { buildFailureModeExample } from "./failure-mode-generator.js";

test("buildFailureModeExample uses only refs from the provided evidence catalog", () => {
  const catalog = [
    { ref: "pr.title" },
    { ref: "file:fastapi/background.py" },
    { ref: "signal:ci_status" },
    { ref: "repo_memory:sensitive_path:fastapi/background.py" },
    { ref: "review_comment:123" },
  ];
  const example = buildFailureModeExample(catalog);
  const allowedRefs = new Set(catalog.map((entry) => entry.ref));

  for (const ref of example.evidence_refs) {
    assert.equal(allowedRefs.has(ref), true);
  }

  for (const failureMode of example.failure_modes) {
    assert.equal(Array.isArray(failureMode.evidence_refs), true);
    assert.equal(failureMode.evidence_refs.length > 0, true);

    for (const ref of failureMode.evidence_refs) {
      assert.equal(allowedRefs.has(ref), true);
    }
  }
});
