import { useEffect, useState } from "react";
import { Player, Thumbnail } from "@remotion/player";
import { TourComposition, FPS, HEIGHT, WIDTH, prepareVideo, resolveVideo, sceneStartFrames, videoFrames } from "@snow/video";

// The video as the export draws it: the same Remotion components, in Remotion's Player. Loaded on its own (React.lazy in
// VideoPreview.jsx) because Remotion is only needed when someone opens this view.
const Wrapper = ({ video }) => <TourComposition video={video} />;

export default function RemotionView({ input, startIndex = 0, autoPlay = false, posterSeconds = null }) {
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
  // Before it is played, a scene that builds up from nothing would show a black frame: show a moment a little way in instead (the video still starts at 0).
  const frames = videoFrames(video);
  const posterFrame = posterSeconds === null ? null : Math.min(Math.max(Math.round(posterSeconds * video.fps), 0), Math.max(frames - 1, 0));
  return (
    <Player
      component={Wrapper}
      inputProps={{ video }}
      durationInFrames={videoFrames(video)}
      fps={video.fps}
      compositionWidth={WIDTH}
      compositionHeight={HEIGHT}
      controls
      autoPlay={autoPlay}
      initialFrame={Math.min(sceneStartFrames(video)[startIndex] ?? 0, Math.max(videoFrames(video) - 1, 0))}
      clickToPlay
      {...(posterFrame === null ? {} : { showPosterWhenUnplayed: true, renderPoster: () => <Thumbnail component={Wrapper} inputProps={{ video }} compositionWidth={WIDTH} compositionHeight={HEIGHT} durationInFrames={frames} fps={video.fps} frameToDisplay={posterFrame} style={{ width: "100%", height: "100%" }} acknowledgeRemotionLicense /> })}
      spaceKeyToPlayOrPause
      acknowledgeRemotionLicense
      style={{ width: "100%", aspectRatio: `${WIDTH} / ${HEIGHT}`, background: "#151413", borderRadius: 8 }}
    />
  );
}

