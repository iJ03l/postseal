import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";

async function main() {
  const entryPoint = path.resolve(__dirname, "index.ts");
  const outPath = path.resolve(__dirname, "..", "out", "postseal-explainer.mp4");
  const browserExecutable = "/usr/bin/google-chrome-stable";

  console.log("Bundling Remotion composition...");
  const serveUrl = await bundle({ entryPoint });

  const composition = await selectComposition({
    serveUrl,
    id: "PostsealExplainer",
    inputProps: { includeVoiceover: true },
    browserExecutable,
  });

  console.log(
    `Rendering ${composition.id}: ${composition.width}x${composition.height} @ ${composition.fps}fps (${composition.durationInFrames} frames)...`
  );

  let lastPct = -1;
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    crf: 19,
    audioBitrate: "192k",
    outputLocation: outPath,
    browserExecutable,
    concurrency: 4,
    onProgress: ({ progress }) => {
      const pct = Math.floor(progress * 100);
      if (pct >= lastPct + 10) {
        lastPct = pct;
        console.log(`Render progress: ${pct}%`);
      }
    },
  });

  console.log("Rendered video:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
