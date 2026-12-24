import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

test("lock refuses mainnet and refuses to run without confirmation", () => {
  const dir = mkdtempSync(join(tmpdir(), "postseal-cli-"));
  spawnSync(process.execPath, [cli, "init", dir], { encoding: "utf8" });
  const path = join(dir, "postseal.config.json");
  const config = JSON.parse(readFileSync(path, "utf8"));
  config.nearNetwork = "mainnet";
  config.contractId = "escrow.near";
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  const mainnet = spawnSync(process.execPath, [cli, "lock", path], { encoding: "utf8" });
  assert.equal(mainnet.status, 1);
  assert.match(mainnet.stderr, /refuses mainnet/);

  config.nearNetwork = "testnet";
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  const unconfirmed = spawnSync(process.execPath, [cli, "lock", path], { encoding: "utf8" });
  assert.equal(unconfirmed.status, 1);
  assert.match(unconfirmed.stderr, /POSTSEAL_CONFIRM_LOCK=yes/);
});

test("recoverable-test refuses mainnet and refuses to run without confirmation", () => {
  const mainnet = spawnSync(process.execPath, [cli, "recoverable-test", "/tmp/postseal-recoverable-refuse"], {
    encoding: "utf8",
    env: { ...process.env, NEAR_NETWORK: "mainnet", POSTSEAL_CONFIRM_RECOVERABLE: "yes" },
  });
  assert.equal(mainnet.status, 1);
  assert.match(mainnet.stderr, /refuses mainnet/);

  const unconfirmed = spawnSync(process.execPath, [cli, "recoverable-test", "/tmp/postseal-recoverable-refuse"], {
    encoding: "utf8",
    env: { ...process.env, NEAR_NETWORK: "testnet", POSTSEAL_CONFIRM_RECOVERABLE: "" },
  });
  assert.equal(unconfirmed.status, 1);
  assert.match(unconfirmed.stderr, /POSTSEAL_CONFIRM_RECOVERABLE=yes/);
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
