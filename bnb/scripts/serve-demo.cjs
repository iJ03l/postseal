const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.DEMO_PORT || 4173);
const DEMO_DIR = path.join(__dirname, "..", "demo");
const DEPLOY_DIR = path.join(__dirname, "..", "deployments");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (urlPath === "/api/deployment") {
    const bscPath = path.join(DEPLOY_DIR, "bscTestnet.json");
    const localPath = path.join(DEPLOY_DIR, "localhost.json");
    const target = fs.existsSync(bscPath)
      ? bscPath
      : fs.existsSync(localPath)
        ? localPath
        : null;
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    if (target) {
      res.end(fs.readFileSync(target, "utf8"));
    } else {
      res.end(JSON.stringify({ deployed: false }));
    }
    return;
  }

  const safePath = path.normalize(urlPath === "/" ? "/index.html" : urlPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(DEMO_DIR, safePath);

  if (!fullPath.startsWith(DEMO_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(fullPath);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, () => {
  console.log(`\nPostseal Sealed Intents Demo running at http://localhost:${PORT}`);
  console.log(`Open in your browser to inspect User/Solver View vs. Live MEV / Chain-Spy View.\n`);
});
