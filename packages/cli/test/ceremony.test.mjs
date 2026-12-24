import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const ceremony = new URL("../../../scripts/ceremony.mjs", import.meta.url).pathname;

test("ceremony dry-run refuses fewer than three contributors", () => {
  const dir = mkdtempSync(join(tmpdir(), "postseal-ceremony-dry-"));
  const result = spawnSync(
    process.execPath,
    [ceremony, "dry-run", "missing.zkey", dir, "2"],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /at least three contributors/);
});

test("ceremony contribute refuses short entropy and does not invent a contributor", () => {
  const dir = mkdtempSync(join(tmpdir(), "postseal-ceremony-"));
  const entropy = join(dir, "entropy.bin");
  writeFileSync(entropy, "short");
  const result = spawnSync(
    process.execPath,
    [ceremony, "contribute", "in.zkey", "out.zkey", "independent-contributor", entropy],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /at least 32 bytes/);
});
