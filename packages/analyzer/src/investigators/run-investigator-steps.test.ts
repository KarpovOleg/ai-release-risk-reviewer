import test from "node:test";
import assert from "node:assert/strict";
import {
  getRequiredInvestigatorStepTargets,
  normalizeInvestigatorAgentTarget,
} from "./run-investigator-steps.js";

test("normalizeInvestigatorAgentTarget accepts canonical names and legacy aliases", () => {
  assert.equal(normalizeInvestigatorAgentTarget("change-intent"), "change-intent");
  assert.equal(normalizeInvestigatorAgentTarget("change_intent_analyzer"), "change-intent");
  assert.equal(normalizeInvestigatorAgentTarget("discussion_analyzer"), "discussion");
  assert.equal(normalizeInvestigatorAgentTarget("failure_mode_generator"), "failure-mode");
  assert.equal(normalizeInvestigatorAgentTarget("rollout_advisor"), "rollout-advisor");
  assert.equal(normalizeInvestigatorAgentTarget("conservative_reviewer"), "conservative-reviewer");
  assert.equal(normalizeInvestigatorAgentTarget("optimistic_reviewer"), "optimistic-reviewer");
  assert.equal(normalizeInvestigatorAgentTarget("final_synthesis"), "final-synthesis");
});

test("getRequiredInvestigatorStepTargets returns the expected prerequisite chain", () => {
  assert.deepEqual(getRequiredInvestigatorStepTargets(), [
    "change-intent",
    "discussion",
    "failure-mode",
    "rollout-advisor",
    "conservative-reviewer",
    "optimistic-reviewer",
    "final-synthesis",
  ]);
  assert.deepEqual(getRequiredInvestigatorStepTargets("change-intent"), ["change-intent"]);
  assert.deepEqual(getRequiredInvestigatorStepTargets("discussion"), ["discussion"]);
  assert.deepEqual(getRequiredInvestigatorStepTargets("failure-mode"), [
    "change-intent",
    "discussion",
    "failure-mode",
  ]);
  assert.deepEqual(getRequiredInvestigatorStepTargets("rollout-advisor"), [
    "change-intent",
    "discussion",
    "failure-mode",
    "rollout-advisor",
  ]);
  assert.deepEqual(getRequiredInvestigatorStepTargets("conservative-reviewer"), [
    "change-intent",
    "discussion",
    "failure-mode",
    "rollout-advisor",
    "conservative-reviewer",
  ]);
  assert.deepEqual(getRequiredInvestigatorStepTargets("optimistic-reviewer"), [
    "change-intent",
    "discussion",
    "failure-mode",
    "rollout-advisor",
    "optimistic-reviewer",
  ]);
  assert.deepEqual(getRequiredInvestigatorStepTargets("final-synthesis"), [
    "change-intent",
    "discussion",
    "failure-mode",
    "rollout-advisor",
    "conservative-reviewer",
    "optimistic-reviewer",
    "final-synthesis",
  ]);
});
