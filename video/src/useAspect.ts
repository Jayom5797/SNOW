import { useEffect, useState } from "react";
import { cancelRender, continueRender, delayRender } from "remotion";

/**
 * A picture's height divided by its width, read once from the file. The frame waits (delayRender) until it is known, so a render never
 * draws a picture at the wrong size and then jumps. Null for no picture. The wait is always released, also when the picture goes away.
 */
export function useAspect(src?: string): number | null {
  const [aspect, setAspect] = useState<number | null>(null);
  const [handle] = useState(() => (src ? delayRender(`Reading the size of ${src}`) : null));
  useEffect(() => {
    if (!src || handle === null) return;
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        continueRender(handle);
      }
    };
    const image = new Image();
    image.onload = () => {
      setAspect(image.naturalHeight / Math.max(image.naturalWidth, 1));
      release();
    };
    image.onerror = () => cancelRender(new Error(`The picture could not be read: ${src}`));
    image.src = src;
    return release;
  }, [src, handle]);
  return aspect;
}
