import React from "react";
import { useCurrentFrame } from "remotion";

// The clock a designed scene reads. In the exported video the scene's frame is Remotion's own. In the editor the Player is one frame wide
// and the editor owns the time (it passes `ms`), so the frame comes from here instead. Every kit piece reads time through useSceneFrame(),
// and the host (SceneHost.tsx) gives scene code the same hook under the name useCurrentFrame, so a scene follows either clock.
export const SceneClock = React.createContext<number | null>(null);

/** The frame of the scene now: the editor's clock when there is one, otherwise Remotion's. */
export function useSceneFrame(): number {
  const own = useCurrentFrame();
  const given = React.useContext(SceneClock);
  return given ?? own;
}
