// Runs the static proof page in headless Chromium and records time, memory,
// download size, and thread count. This is not a real phone test.
// Usage: node scripts/measure_browser_proof.mjs <page-dir> <chrome-binary> [cpu-throttle]

import { createServer } from "node:http";
import { readFileSync, statSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { spawn, execSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const pageDir = process.argv[2];
const chromeBin = process.argv[3] || "google-chrome";
const throttle = Number(process.argv[4] || 1);
if (!pageDir) throw new Error("usage: measure_browser_proof.mjs <page-dir> <chrome> [throttle]");

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".zkey": "application/octet-stream",
};

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const rel = url.pathname === "/" ? "prove.html" : url.pathname.slice(1);
  const path = join(pageDir, rel);
  if (!path.startsWith(pageDir) || !existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404);
    res.end("missing");
    return;
  }
  res.writeHead(200, {
    "Content-Type": types[extname(path)] || "application/octet-stream",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cache-Control": "no-store",
  });
  res.end(readFileSync(path));
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const pageUrl = `http://127.0.0.1:${port}/prove.html`;

const debugPort = 9200 + Math.floor(Math.random() * 500);
const userData = `/tmp/postseal-chrome-${debugPort}`;
mkdirSync(userData, { recursive: true });
const chrome = spawn(
  chromeBin,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${debugPort}`,
    "about:blank",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);

let stderr = "";
chrome.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

async function waitForDebugger() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
      const page = list.find((item) => item.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome is still starting.
    }
    await delay(100);
  }
  throw new Error(`chrome did not start: ${stderr.slice(-800)}`);
}

function rssKib() {
  // Best-effort sum is collected by the caller from the printed pid.
  return chrome.pid;
}

const pageWsUrl = await waitForDebugger();
const ws = new WebSocket(pageWsUrl);
let nextId = 1;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  }
});
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve);
  ws.addEventListener("error", reject);
});

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

await send("Page.enable");
await send("Runtime.enable");
if (throttle > 1) {
  await send("Emulation.setCPUThrottlingRate", { rate: throttle });
}
await send("Page.navigate", { url: pageUrl });
await delay(1500);
await send("Runtime.evaluate", {
  expression: "document.getElementById('run').click()",
});

const started = Date.now();
let result = null;
let peakRssKib = 0;
while (Date.now() - started < 15 * 60 * 1000) {
  peakRssKib = Math.max(peakRssKib, sampleChromeRss(chrome.pid));
  const evaluated = await send("Runtime.evaluate", {
    expression: "globalThis.__POSTSEAL_RESULT__ || null",
    returnByValue: true,
  });
  if (evaluated.result && evaluated.result.value) {
    result = evaluated.result.value;
    break;
  }
  await delay(500);
}
peakRssKib = Math.max(peakRssKib, sampleChromeRss(chrome.pid));

const files = [
  "prove.html",
  "prove.js",
  "vendor/snarkjs.min.js",
  "artifacts/claim-input.json",
  "artifacts/claim.wasm",
  "artifacts/circuit_final.zkey",
  "artifacts/verification_key.json",
];
const downloadBytes = files
  .map((name) => {
    const path = join(pageDir, name);
    return existsSync(path) ? statSync(path).size : 0;
  })
  .reduce((a, b) => a + b, 0);

const report = {
  label: "Headless Chromium on a cloud VM. Not a real phone test.",
  throttle,
  download_bytes: downloadBytes,
  peak_rss_kib: peakRssKib,
  chrome_pid: rssKib(),
  result,
  timed_out: result === null,
};
console.log(JSON.stringify(report, null, 2));
writeFileSync(join(pageDir, `browser-result-throttle-${throttle}.json`), JSON.stringify(report, null, 2));

ws.close();
chrome.kill("SIGTERM");
server.close();
if (!result || !result.ok) process.exit(1);

function sampleChromeRss(rootPid) {
  // Sum RSS of the Chrome parent and its descendants.
  const kids = new Map();
  const proc = spawnSyncPs();
  for (const line of proc.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const pid = Number(parts[0]);
    const ppid = Number(parts[1]);
    const rss = Number(parts[2]);
    if (!kids.has(ppid)) kids.set(ppid, []);
    kids.get(ppid).push({ pid, rss });
  }
  let total = 0;
  const stack = [rootPid];
  const seen = new Set();
  while (stack.length) {
    const pid = stack.pop();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const self = [...(kids.get(pid) || [])];
    // include the process itself
    const row = proc.split("\n").find((line) => line.trim().startsWith(`${pid} `));
    if (row) total += Number(row.trim().split(/\s+/)[2] || 0);
    for (const child of kids.get(pid) || []) stack.push(child.pid);
    void self;
  }
  return total;
}

function spawnSyncPs() {
  return execSync("ps -eo pid=,ppid=,rss=", { encoding: "utf8" });
}
