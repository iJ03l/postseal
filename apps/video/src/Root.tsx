import React from "react";
import { Composition } from "remotion";
import timings from "./timings.json";
import {
  explainerSchema,
  PostsealExplainer,
  TOTAL_DURATION_FRAMES,
} from "./PostsealExplainer";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="PostsealExplainer"
      component={PostsealExplainer}
      durationInFrames={TOTAL_DURATION_FRAMES}
      fps={timings.fps}
      width={1920}
      height={1080}
      schema={explainerSchema}
      defaultProps={{
        includeVoiceover: true,
      }}
    />
  );
};
