import assert from "node:assert/strict";
import test from "node:test";
import { createCliArgs, parseOptionalPositiveInteger, parsePositiveInteger, parseRepoTarget } from "./cli.js";

test("createCliArgs reads inline and separate option values", () => {
  const args = createCliArgs(["node", "script", "--owner=fastapi", "--repo", "fastapi", "--verbose"]);

  assert.equal(args.getArgumentValue("owner"), "fastapi");
  assert.equal(args.getArgumentValue("repo"), "fastapi");
  assert.equal(args.hasFlag("verbose"), true);
});

test("parsePositiveInteger and parseOptionalPositiveInteger handle valid values", () => {
  assert.equal(parsePositiveInteger("20", "limit"), 20);
  assert.equal(parseOptionalPositiveInteger("5", "limit"), 5);
  assert.equal(parseOptionalPositiveInteger(undefined, "limit"), undefined);
});

test("parseRepoTarget falls back to FastAPI defaults", () => {
  const args = createCliArgs(["node", "script"]);

  assert.deepEqual(parseRepoTarget(args.getArgumentValue), {
    owner: "fastapi",
    repo: "fastapi",
  });
});
