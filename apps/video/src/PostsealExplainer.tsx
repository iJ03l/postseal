import React, { useEffect, useState } from "react";
import { continueRender, delayRender, Sequence, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import { wipe } from "@remotion/transitions/wipe";
import { z } from "zod";
import timings from "./timings.json";
import { Scene1Leak } from "./scenes/Scene1Leak";
import { Scene2Hero } from "./scenes/Scene2Hero";
import { Scene3PayEncrypt } from "./scenes/Scene3PayEncrypt";
import { Scene4BlindSolvers } from "./scenes/Scene4BlindSolvers";
import { Scene5GaslessClaim } from "./scenes/Scene5GaslessClaim";
import { Scene6Finale } from "./scenes/Scene6Finale";

export const explainerSchema = z.object({
  includeVoiceover: z.boolean().default(true),
});

export type ExplainerProps = z.infer<typeof explainerSchema>;

const SC = timings.scenes;
const T_FRAMES = timings.transitionFrames;

export const TOTAL_DURATION_FRAMES =
  SC.scene1.durationInFrames +
  SC.scene2.durationInFrames +
  SC.scene3.durationInFrames +
  SC.scene4.durationInFrames +
  SC.scene5.durationInFrames +
  SC.scene6.durationInFrames -
  5 * T_FRAMES;

const SceneAudio: React.FC<{ src: string; delay: number; enabled: boolean }> = ({
  src,
  delay,
  enabled,
}) => {
  if (!enabled) return null;
  return (
    <Sequence from={delay}>
      <Audio src={staticFile(src)} volume={1} />
    </Sequence>
  );
};

export const PostsealExplainer: React.FC<ExplainerProps> = ({ includeVoiceover }) => {
  const [fontsHandle] = useState(() => delayRender("Load local Satoshi & JetBrains Mono"));

  useEffect(() => {
    const linkId = "postseal-local-fonts";
    let link = document.getElementById(linkId) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement("link");
      link.id = linkId;
      link.rel = "stylesheet";
      link.href = staticFile("fonts/fonts.css");
      document.head.appendChild(link);
    }

    const done = () => {
      void document.fonts.ready.then(() => {
        continueRender(fontsHandle);
      });
    };

    if (link.sheet) {
      done();
    } else {
      link.addEventListener("load", done, { once: true });
      link.addEventListener("error", () => continueRender(fontsHandle), { once: true });
    }
  }, [fontsHandle]);

  const transTiming = linearTiming({ durationInFrames: T_FRAMES });

  return (
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={SC.scene1.durationInFrames}>
        <Scene1Leak />
        <SceneAudio src={SC.scene1.audio} delay={SC.scene1.audioDelayFrames} enabled={includeVoiceover} />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition presentation={wipe({ direction: "from-right" })} timing={transTiming} />

      <TransitionSeries.Sequence durationInFrames={SC.scene2.durationInFrames}>
        <Scene2Hero />
        <SceneAudio src={SC.scene2.audio} delay={SC.scene2.audioDelayFrames} enabled={includeVoiceover} />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition presentation={slide({ direction: "from-right" })} timing={transTiming} />

      <TransitionSeries.Sequence durationInFrames={SC.scene3.durationInFrames}>
        <Scene3PayEncrypt />
        <SceneAudio src={SC.scene3.audio} delay={SC.scene3.audioDelayFrames} enabled={includeVoiceover} />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition presentation={fade()} timing={transTiming} />

      <TransitionSeries.Sequence durationInFrames={SC.scene4.durationInFrames}>
        <Scene4BlindSolvers />
        <SceneAudio src={SC.scene4.audio} delay={SC.scene4.audioDelayFrames} enabled={includeVoiceover} />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition presentation={slide({ direction: "from-bottom" })} timing={transTiming} />

      <TransitionSeries.Sequence durationInFrames={SC.scene5.durationInFrames}>
        <Scene5GaslessClaim />
        <SceneAudio src={SC.scene5.audio} delay={SC.scene5.audioDelayFrames} enabled={includeVoiceover} />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition presentation={fade()} timing={transTiming} />

      <TransitionSeries.Sequence durationInFrames={SC.scene6.durationInFrames}>
        <Scene6Finale />
        <SceneAudio src={SC.scene6.audio} delay={SC.scene6.audioDelayFrames} enabled={includeVoiceover} />
      </TransitionSeries.Sequence>
    </TransitionSeries>
  );
};
