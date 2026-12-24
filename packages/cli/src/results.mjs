// Local results page. Built from verify output. Not hosted.

export function renderResultsPage(result) {
  const rows = Object.entries(result.steps || {})
    .map(([name, item]) => {
      const link = item.explorer ? `<a href="${escapeHtml(item.explorer)}">${escapeHtml(item.hash || "transaction")}</a>` : "";
      return `<tr><td>${escapeHtml(name)}</td><td>${escapeHtml(item.status)}</td><td>${escapeHtml(item.detail || "")}</td><td>${link}</td></tr>`;
    })
    .join("\n");
  const notes = (result.notes || []).map((note) => `<li>${escapeHtml(note)}</li>`).join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>postseal verify</title>
  <style>
    body { font-family: sans-serif; margin: 1.5rem; max-width: 60rem; line-height: 1.45; }
    table { border-collapse: collapse; width: 100%; }
    td, th { border: 1px solid #ccc; padding: 0.4rem; text-align: left; vertical-align: top; }
    .overall { font-size: 1.4rem; font-weight: 700; }
  </style>
</head>
<body>
  <h1>postseal verify</h1>
  <p class="overall">Overall: ${escapeHtml(result.overall)}</p>
  <p>Network: ${escapeHtml(result.network || "")}. Contract: ${escapeHtml(result.contract_id || "")}.</p>
  <p>PASS appears only when every step is REAL. INCOMPLETE is not a pass.</p>
  <table>
    <thead><tr><th>Step</th><th>Status</th><th>Detail</th><th>Explorer</th></tr></thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  <ul>${notes}</ul>
</body>
</html>
`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
