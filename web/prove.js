const statusEl = document.getElementById("status");
const runButton = document.getElementById("run");

function setStatus(text) {
  statusEl.textContent = text;
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`failed to load ${path}: ${response.status}`);
  }
  return response.json();
}

runButton.addEventListener("click", async () => {
  runButton.disabled = true;
  const started = performance.now();
  try {
    if (!globalThis.snarkjs) {
      throw new Error("snarkjs is not loaded");
    }
    setStatus("Loading synthetic input.");
    const input = await loadJson("./artifacts/claim-input.json");
    setStatus("Proving. This can take a while.");
    const proved = await snarkjs.groth16.fullProve(
      input,
      "./artifacts/claim.wasm",
      "./artifacts/circuit_final.zkey",
    );
    const verificationKey = await loadJson("./artifacts/verification_key.json");
    const verified = await snarkjs.groth16.verify(
      verificationKey,
      proved.publicSignals,
      proved.proof,
    );
    const seconds = ((performance.now() - started) / 1000).toFixed(3);
    const threads = navigator.hardwareConcurrency || "unknown";
    setStatus(
      [
        verified ? "success" : "failed",
        `seconds=${seconds}`,
        `threads=${threads}`,
        `public_signals=${proved.publicSignals.length}`,
      ].join("\n"),
    );
    globalThis.__POSTSEAL_RESULT__ = {
      ok: verified,
      seconds: Number(seconds),
      threads,
      publicSignals: proved.publicSignals.length,
    };
  } catch (error) {
    const seconds = ((performance.now() - started) / 1000).toFixed(3);
    setStatus(`failed\nseconds=${seconds}\n${error && error.message ? error.message : error}`);
    globalThis.__POSTSEAL_RESULT__ = {
      ok: false,
      seconds: Number(seconds),
      error: String(error && error.message ? error.message : error),
    };
  } finally {
    runButton.disabled = false;
  }
});
