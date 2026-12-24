import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const cli = new URL("../src/postseal.mjs", import.meta.url).pathname;

test("init writes empty integrator fields and no default host", () => {
  const dir = mkdtempSync(join(tmpdir(), "postseal-cli-"));
  const result = spawnSync(process.execPath, [cli, "init", dir], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(readFileSync(join(dir, "postseal.config.json"), "utf8"));
  assert.equal(config.googleClientId, "");
  assert.equal(config.contractId, "");
  assert.equal(config.proverUrl, "");
  assert.equal(config.claimBaseUrl, "");
  assert.equal(config.payoutOperator, undefined);
  assert.deepEqual(config.expectedMeasurements, []);
  assert.equal(config.teeProvider, "dstack-tdx");
  assert.equal(JSON.stringify(config).includes("uprail"), false);
});

test("check refuses an unfinished config", () => {
  const dir = mkdtempSync(join(tmpdir(), "postseal-cli-"));
  spawnSync(process.execPath, [cli, "init", dir], { encoding: "utf8" });
  const result = spawnSync(process.execPath, [cli, "check", join(dir, "postseal.config.json")], {
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /googleClientId is required/);
});
