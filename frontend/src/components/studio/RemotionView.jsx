import { useEffect, useState } from "react";
import { Player } from "@remotion/player";
import { TourComposition, FPS, HEIGHT, WIDTH, prepareVideo, resolveVideo, videoFrames } from "@snow/video";

// The video as the export draws it: the same Remotion components, in Remotion's Player. Loaded on its own (React.lazy in
// VideoPreview.jsx) because Remotion is only needed when someone opens this view.
const Wrapper = ({ video }) => <TourComposition video={video} />;

export default function RemotionView({ input }) {
  const [video, setVideo] = useState(null);
  useEffect(() => {
    let stale = false;
    // Code colours are worked out here once, with the built-in colouring (the export uses Code Hike's, so the colours can differ a little).
    prepareVideo(resolveVideo(input, { fps: FPS })).then((prepared) => !stale && setVideo(prepared));
    return () => {
      stale = true;
    };
  }, [input]);
  if (!video) return <p role="status">Preparing the video...</p>;
  return (
    <Player
      component={Wrapper}
      inputProps={{ video }}
      durationInFrames={videoFrames(video)}
      fps={video.fps}
      compositionWidth={WIDTH}
      compositionHeight={HEIGHT}
      controls
      clickToPlay
      spaceKeyToPlayOrPause
      acknowledgeRemotionLicense
      style={{ width: "100%", aspectRatio: `${WIDTH} / ${HEIGHT}`, background: "#151413", borderRadius: 8 }}
    />
  );
}

