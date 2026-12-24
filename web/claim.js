import {
  accountFromPhrase,
  claimPageState,
  createFreshPayout,
  loadResume,
  runOnward,
  runShield,
  saveResume,
  signerFromPrivateKey,
} from "./shield.js";

const statusEl = document.getElementById("status");
const metaEl = document.getElementById("claim-meta");
const appNameEl = document.getElementById("app-name");
const payoutEl = document.getElementById("payout");
const payoutConfirmEl = document.getElementById("payout-confirm");
const testLabel = document.getElementById("test-label");
const privacyNote = document.getElementById("privacy-note");
const recoveryEl = document.getElementById("recovery");

function setStatus(text) {
  statusEl.textContent = text;
}

function query() {
  const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
  const fromHash = new URLSearchParams(hash);
  return {
    get(key) {
      if (new URLSearchParams(window.location.search).has("salt")) return null;
      return fromHash.get(key);
    },
  };
}

function hex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(value) {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

async function payoutNonce(claimId, payout) {
  const prefix = new TextEncoder().encode("postseal-payout-v1");
  const rest = new TextEncoder().encode(`${claimId}:${payout}`);
  const joined = new Uint8Array(prefix.length + rest.length);
  joined.set(prefix, 0);
  joined.set(rest, prefix.length);
  return hex(await sha256(joined));
}

function quoteReportData(quoteHex) {
  const quote = fromHex(quoteHex);
  const start = 48 + 520;
  if (quote.length < start + 64) throw new Error("quote too short");
  return quote.slice(start, start + 64);
}

function asBytes(value) {
  if (!value) return new Uint8Array();
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (value.type === "Buffer" && Array.isArray(value.data)) return Uint8Array.from(value.data);
  if (typeof value === "string" && /^[0-9a-f]+$/i.test(value) && value.length % 2 === 0) {
    return fromHex(value);
  }
  return new Uint8Array();
}

async function replayRtmr3(eventLog) {
  let rtmr = new Uint8Array(48);
  for (const event of eventLog || []) {
    if (event.imr !== 3) continue;
    const digest = asBytes(event.digest);
    if (digest.length !== 48) throw new Error("bad event digest");
    const joined = new Uint8Array(96);
    joined.set(rtmr, 0);
    joined.set(digest, 48);
    rtmr = new Uint8Array(await crypto.subtle.digest("SHA-384", joined));
  }
  return hex(rtmr);
}

function quoteMeasurements(quoteHex) {
  const quote = fromHex(quoteHex);
  if (quote.length < 568) throw new Error("quote too short");
  return {
    mr_td: hex(quote.slice(184, 232)),
    rtmr0: hex(quote.slice(376, 424)),
    rtmr1: hex(quote.slice(424, 472)),
    rtmr2: hex(quote.slice(472, 520)),
    rtmr3: hex(quote.slice(520, 568)),
  };
}

async function viewClaim(config, claimId) {
  const response = await fetch(config.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "claim",
      method: "query",
      params: {
        request_type: "call_function",
        finality: "final",
        account_id: config.contractId,
        method_name: "get_claim",
        args_base64: btoa(JSON.stringify({ claim_id: String(claimId) })),
      },
    }),
  });
  const body = await response.json();
  if (!body.result || !body.result.result) return null;
  const decoded = new TextDecoder().decode(Uint8Array.from(body.result.result));
  return JSON.parse(decoded);
}

function claimState(record) {
  if (!record) return "missing";
  if (record.refunded || record.payout_status === "refunded") return "refunded";
  if (record.claimed || record.payout_status === "paid" || record.payout_status === "recovered") return "already claimed";
  if (record.payout_status === "paying" || record.payout_status === "refunding" || record.payout_status === "recovering") return "paying";
  if (record.payout_status === "payout_failed") return "payout failed";
  const expiryNs = BigInt(record.expiry_ns);
  const nowNs = BigInt(Date.now()) * 1000000n;
  if (nowNs >= expiryNs) return "expired";
  return "open";
}

async function encryptForEnclave(publicKeyHex, payload) {
  const serverKey = await crypto.subtle.importKey("raw", fromHex(publicKeyHex), { name: "X25519" }, false, []);
  const ephemeral = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
  const shared = await crypto.subtle.deriveBits({ name: "X25519", public: serverKey }, ephemeral.privateKey, 256);
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode("postseal-token-v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  return {
    ephemeral_public_key: hex(new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey))),
    iv: hex(iv),
    ciphertext: hex(new Uint8Array(ciphertext)),
  };
}

async function verifyAttestation(config) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(32)));
  const response = await fetch(`${config.apiOrigin}/attestation?nonce=${nonce}`);
  if (!response.ok) throw new Error("attestation failed");
  const att = await response.json();
  if (att.nonce !== nonce) throw new Error("nonce mismatch");
  const allowed = await fetch("./allowed-measurements.json").then((item) => item.json());
  if (config.attestationMode === "tdx") {
    if (!allowed.tdx_measurements || allowed.tdx_measurements.length === 0) {
      throw new Error("production measurements missing");
    }
    if ((allowed.measurements || []).some((item) => String(item).includes("simulated"))) {
      throw new Error("simulated measurement refused");
    }
  }

  const expected = new Uint8Array(64);
  expected.set(await sha256(fromHex(att.public_key)), 0);
  expected.set(fromHex(nonce), 32);
  const actual = quoteReportData(att.quote);
  if (hex(actual) !== hex(expected)) throw new Error("quote does not bind the key and nonce");

  if (config.attestationMode === "simulator") {
    if (!att.simulated) throw new Error("simulator page refused a non-simulator response");
    if (!allowed.measurements.includes(att.measurement)) throw new Error("measurement rejected");
    testLabel.style.display = "block";
    privacyNote.textContent = "TEST MODE. The dstack simulator is not real sealed hardware. This test process can see the email while it makes the proof. It does not store the email or the ID token. The payment is not fully invisible.";
    return att;
  }
  if (att.simulated) throw new Error("simulated quote refused");

  const measured = quoteMeasurements(att.quote);
  const match = (allowed.tdx_measurements || []).some((item) =>
    item.mr_td === measured.mr_td &&
    item.rtmr0 === measured.rtmr0 &&
    item.rtmr1 === measured.rtmr1 &&
    item.rtmr2 === measured.rtmr2 &&
    item.rtmr3 === measured.rtmr3
  );
  if (!match) throw new Error("measurement rejected");
  if (hex(await replayRtmr3(att.event_log)) !== measured.rtmr3) {
    throw new Error("event log does not match the quote");
  }
  const compose = (att.event_log || []).find((event) => event.event === "compose-hash" && event.imr === 3);
  const allowedCompose = (allowed.tdx_measurements || []).map((item) => item.compose_hash).filter(Boolean);
  if (allowedCompose.length > 0) {
    const payload = hex(asBytes(compose && compose.event_payload));
    if (!allowedCompose.includes(payload)) throw new Error("compose hash rejected");
  }

  const qvl = await import("./vendor/dcap-qvl-web.js");
  await qvl.default();
  const collateral = await qvl.js_get_collateral(config.pccsUrl, fromHex(att.quote));
  const verdict = qvl.js_verify(fromHex(att.quote), collateral, BigInt(Math.floor(Date.now() / 1000)));
  if (!verdict || verdict.status !== "UpToDate") throw new Error("quote verification failed");
  privacyNote.textContent = "The email is processed in sealed hardware. This page checked the attestation before sending the token. The enclave does not store the email or the ID token. The payment is not fully invisible. The claim id, the payout account, the amount, and the time stay public. After the public credit, this page moves the balance to the confidential account. The shield memo is encrypted, so the confidential recipient is not plaintext in that memo. An optional later transfer can move that confidential balance to the usual account. An observer still sees the public credit to the payout account. The confidential transfer is not on the public chain. 1Click and the private relay can see it.";
  return att;
}

async function checkPageHashes() {
  const manifest = await fetch("./claim-build.json").then((response) => response.json());
  for (const [file, expected] of Object.entries(manifest.files || {})) {
    const bytes = await fetch(`./${file}`).then((response) => response.arrayBuffer());
    const digest = hex(await sha256(bytes));
    if (digest !== expected) throw new Error(`claim page file ${file} does not match the published hash`);
  }
}

let activePayout = null;
let activeSigner = null;

function integratorSigner() {
  const signer = window.postsealSigner;
  if (!signer || typeof signer.accountId !== "string" || typeof signer.signNep413 !== "function") {
    return null;
  }
  return signer;
}

function usualSigner() {
  const signer = window.postsealUsualSigner;
  if (!signer || typeof signer.accountId !== "string" || typeof signer.signNep413 !== "function") {
    return null;
  }
  return signer;
}

function hidePhraseUi() {
  for (const id of ["fresh-account", "fresh-account-note", "recover-phrase-label", "recover-phrase", "recover-account", "recovery"]) {
    const node = document.getElementById(id);
    if (node) node.style.display = "none";
  }
}

async function freshPayoutAccount(claimId, salt) {
  const created = await createFreshPayout();
  activePayout = created;
  if (claimId && salt) {
    await saveResume(claimId, salt, {
      phrase: created.phrase,
      payoutAccount: created.account,
    });
  }
  return created;
}

async function finishPublicClaim(config, claimId, salt, payout, amount, txHash) {
  setStatus(`Claimed publicly. Transaction ${txHash || ""}. Moving to private.`);
  const wallet = integratorSigner();
  if (wallet && wallet.accountId === payout) {
    activeSigner = wallet;
  }
  if (!activeSigner || activeSigner.accountId !== payout) {
    if (!activePayout || activePayout.account !== payout) {
      const resume = await loadResume(claimId, salt);
      if (resume?.phrase) activePayout = await accountFromPhrase(resume.phrase);
    }
    if (activePayout && activePayout.account === payout) {
      activeSigner = signerFromPrivateKey(activePayout.account, activePayout.key);
    }
  }
  if (!activeSigner || activeSigner.accountId !== payout) {
    setStatus("Claimed publicly. Sign with the payout account to move this balance to private.");
    return;
  }
  try {
    const resume = await loadResume(claimId, salt);
    const shielded = await runShield({
      apiOrigin: config.apiOrigin,
      claimId,
      saltHex: salt,
      payoutAccount: payout,
      amount,
      recipient: payout,
      signer: activeSigner,
      resume,
    });
    const confirmed = Boolean(shielded.confidentialBalanceConfirmed);
    const state = claimPageState({
      claimedPublicly: true,
      oneClickStatus: shielded.status,
      confidentialBalanceConfirmed: confirmed,
    });
    if (state !== "private") {
      setStatus("Moving to private. The payment stays public until the shield succeeds and your confidential balance read confirms it.");
      return;
    }
    const usual = String(config.usualAccount || "").trim();
    if (usual && usual !== payout) {
      const confirmSigner = usualSigner();
      if (!confirmSigner || confirmSigner.accountId !== usual) {
        setStatus("Shield confirmed on the payout account. The usual account must sign to confirm the onward confidential transfer.");
        return;
      }
      const moved = await runOnward({
        apiOrigin: config.apiOrigin,
        claimId,
        saltHex: salt,
        payoutAccount: payout,
        usualAccount: usual,
        amount,
        signer: activeSigner,
        usualSigner: confirmSigner,
        resume: await loadResume(claimId, salt),
      });
      if (moved.status === "SUCCESS" && moved.confidentialBalanceConfirmed) {
        const label = moved.simulated || shielded.simulated ? " SIMULATED mock transfer, not Confidential Intents." : "";
        setStatus(`Private. The usual account confidential balance read confirmed the credit.${label}`);
        return;
      }
      setStatus("Moving to private. The usual account balance is not confirmed yet.");
      return;
    }
    const label = shielded.simulated ? " SIMULATED mock shield, not Confidential Intents." : "";
    setStatus(`Private. The recipient confidential balance read confirmed the credit.${label}`);
  } catch (error) {
    setStatus(`Claimed publicly. The move to private failed: ${error.message || error}. The balance stays on the payout account. Retry is safe.`);
  }
}

async function main() {
  try {
    await checkPageHashes();
  } catch (error) {
    setStatus(String(error.message || error));
    return;
  }
  const paramsEarly = query();
  const claimIdEarly = paramsEarly.get("claim_id");
  const saltEarly = paramsEarly.get("salt");
  const freshButton = document.getElementById("fresh-account");
  if (freshButton) {
    freshButton.addEventListener("click", async () => {
      try {
        const created = await freshPayoutAccount(claimIdEarly, saltEarly);
        payoutEl.value = created.account;
        recoveryEl.textContent = `Recovery phrase, write these 16 words down:\n${created.phrase}`;
        setStatus("Fresh payout account created. Write down the recovery phrase.");
      } catch {
        setStatus("This browser could not create a fresh payout account. Enter an account you control.");
      }
    });
  }
  const recoverButton = document.getElementById("recover-account");
  if (recoverButton) {
    recoverButton.addEventListener("click", async () => {
      try {
        const restored = await accountFromPhrase(document.getElementById("recover-phrase").value);
        activePayout = restored;
        payoutEl.value = restored.account;
        if (claimIdEarly && saltEarly) {
          await saveResume(claimIdEarly, saltEarly, { phrase: restored.phrase, payoutAccount: restored.account });
        }
        setStatus("Payout account restored from the recovery phrase.");
      } catch (error) {
        setStatus(String(error.message || error));
      }
    });
  }
  const walletEarly = integratorSigner();
  if (walletEarly) {
    hidePhraseUi();
    payoutEl.value = walletEarly.accountId;
    payoutEl.readOnly = true;
    activeSigner = walletEarly;
  }
  const config = await fetch("./claim-config.json").then((response) => response.json());
  if (config.payoutRoute && config.payoutRoute !== "confidential-intents" && config.attestationMode === "tdx") {
    setStatus("Production payout settings are missing.");
    return;
  }
  if (config.attestationMode === "simulator") {
    testLabel.style.display = "block";
  } else if (config.attestationMode !== "tdx") {
    setStatus("Attestation mode is missing. The Google token will not be sent.");
    return;
  }
  if (!config.googleClientId) {
    setStatus("The integrator Google client ID is missing. The Google token will not be sent.");
    return;
  }
  const params = query();
  const claimId = params.get("claim_id");
  const salt = params.get("salt");
  const commitment = params.get("commitment");
  const appName = (params.get("app") || "postseal claim").slice(0, 80);
  appNameEl.textContent = `App: ${appName}`;
  if (!claimId || !salt || !commitment) {
    setStatus("This claim link is missing the claim id, salt, or commitment.");
    return;
  }

  let attested;
  try {
    attested = await verifyAttestation(config);
  } catch {
    setStatus("Attestation failed. The Google token will not be sent.");
    return;
  }
  if (!config.contractId) {
    setStatus("The claim page has no contract configured yet.");
    return;
  }

  const record = await viewClaim(config, claimId);
  const state = claimState(record);
  metaEl.textContent = `Claim ${claimId} on ${config.nearNetwork}. Audience ${record.audience || config.googleClientId}.`;
  if (state === "refunded") {
    setStatus("Refunded. This claim was returned to the sender.");
    return;
  }
  if (state === "already claimed") {
    const resume = salt && claimId ? await loadResume(claimId, salt) : null;
    if (walletEarly && walletEarly.accountId === record.payout_account) {
      activeSigner = walletEarly;
      payoutEl.value = walletEarly.accountId;
    } else if (resume?.phrase) {
      activePayout = await accountFromPhrase(resume.phrase);
      payoutEl.value = resume.payoutAccount || activePayout.account;
    }
    await finishPublicClaim(config, claimId, salt, record.payout_account, String(record.amount?.["0"] ?? record.amount), "");
    return;
  }
  if (state === "paying") {
    setStatus("Claim accepted. The payout is still moving.");
    return;
  }
  if (state === "payout failed") {
    setStatus("The payout failed. The recipient can retry or recover it, and the sender can refund it.");
    return;
  }
  if (state === "expired") {
    setStatus("Expired. This claim can no longer be paid.");
    return;
  }
  if (state === "missing") {
    setStatus("This claim was not found.");
    return;
  }

  if (claimId && salt) {
    const resume = await loadResume(claimId, salt);
    if (walletEarly) {
      payoutEl.value = walletEarly.accountId;
    } else if (resume?.phrase) {
      activePayout = await accountFromPhrase(resume.phrase);
      payoutEl.value = activePayout.account;
      recoveryEl.textContent = "This browser restored the payout account from the saved recovery phrase.";
    } else if (!payoutEl.value) {
      const created = await freshPayoutAccount(claimId, salt);
      payoutEl.value = created.account;
      recoveryEl.textContent = `Recovery phrase, write these 16 words down:\n${created.phrase}`;
    }
  }
  setStatus("Check the payout account, then sign in with Google.");
  const startButton = document.createElement("button");
  startButton.type = "button";
  startButton.textContent = "Continue to Google sign-in";
  document.getElementById("google-button").appendChild(startButton);

  startButton.addEventListener("click", async () => {
    const payout = payoutEl.value.trim();
    if (!/^[a-z0-9._-]{2,64}$/.test(payout)) {
      setStatus("Enter a valid payout account before signing in.");
      return;
    }
    payoutConfirmEl.textContent = `App ${appName} will pay ${payout}. Sign in only if both are correct.`;
    const nonce = await payoutNonce(claimId, payout);
    setStatus("Signing in.");
    if (!window.google || !google.accounts || !google.accounts.id) {
      setStatus("Google sign-in did not load.");
      return;
    }
    google.accounts.id.initialize({
      client_id: config.googleClientId,
      nonce,
      ux_mode: "popup",
      callback: async (response) => {
        setStatus("Making the proof.");
        try {
          const envelope = await encryptForEnclave(attested.public_key, {
            id_token: response.credential,
            claim_id: claimId,
            payout_account: payout,
            salt_hex: salt,
            commitment_hex: commitment,
          });
          const proved = await fetch(`${config.apiOrigin}/prove`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ envelope }),
          });
          const provedBody = await proved.json();
          if (!proved.ok) {
            if (provedBody.error === "wrong_account") {
              setStatus("Wrong Google account. This sign-in does not match the claim.");
              return;
            }
            if (provedBody.error === "expired") {
              setStatus("Expired. The Google token or the claim is no longer valid.");
              return;
            }
            setStatus("The proof could not be made.");
            return;
          }
          const relayed = await fetch(`${config.apiOrigin}/relay`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              claim_id: claimId,
              payout_account: payout,
              proof: provedBody.proof,
              public_signals: provedBody.public_signals,
            }),
          });
          const relayBody = await relayed.json();
          if (!relayed.ok) {
            const again = claimState(await viewClaim(config, claimId));
            if (again === "already claimed") {
              setStatus("Already claimed.");
              return;
            }
            if (again === "refunded") {
              setStatus("Refunded. This claim was returned to the sender.");
              return;
            }
            if (again === "expired") {
              setStatus("Expired. This claim can no longer be paid.");
              return;
            }
            setStatus("The claim was not paid.");
            return;
          }
          const claimedRecord = await viewClaim(config, claimId);
          const after = claimState(claimedRecord);
          if (after === "already claimed") {
            await finishPublicClaim(
              config,
              claimId,
              salt,
              payout,
              String(claimedRecord.amount?.["0"] ?? claimedRecord.amount),
              relayBody.transaction_hash,
            );
            return;
          }
          if (after === "paying") {
            setStatus(`Claim accepted. The payout is still moving. Transaction ${relayBody.transaction_hash}.`);
            return;
          }
          if (after === "payout failed") {
            setStatus("The payout failed. The recipient can retry or recover it, and the sender can refund it.");
            return;
          }
          setStatus(`Claim submitted. Transaction ${relayBody.transaction_hash}.`);
        } catch {
          setStatus("The claim request failed.");
        }
      },
    });
    google.accounts.id.renderButton(document.getElementById("google-button"), {
      theme: "outline",
      size: "large",
    });
    startButton.remove();
  });
}

main().catch(() => setStatus("The claim page could not load."));
