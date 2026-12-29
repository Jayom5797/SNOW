import { continueRender, delayRender, staticFile } from "remotion";
import { loadFont } from "@remotion/fonts";

// Remotion's browser has no fonts of its own: without these the text is invisible in a render. Files live in video/public/fonts.
// Only the Remotion entry (Studio and render) loads them; the app has its own @font-face rules for the Player.
let started = false;
export function loadVideoFonts() {
  if (started) return;
  started = true;
  const wait = delayRender("Loading fonts");
  Promise.all([
    loadFont({ family: "Inter Tight", url: staticFile("fonts/InterTight.woff2"), weight: "100 900" }),
    loadFont({ family: "Roboto Mono", url: staticFile("fonts/RobotoMono-400.woff2"), weight: "400" }),
    loadFont({ family: "Roboto Mono", url: staticFile("fonts/RobotoMono-700.woff2"), weight: "700" }),
    loadFont({ family: "Cinzel", url: staticFile("fonts/Cinzel.woff2"), weight: "400 900" }),
    // The faces the other visual styles are set in (shared/styles.js).
    loadFont({ family: "Fraunces", url: staticFile("fonts/Fraunces.woff2"), weight: "100 900" }),
    loadFont({ family: "Orbitron", url: staticFile("fonts/Orbitron.woff2"), weight: "400 900" }),
    loadFont({ family: "Bricolage Grotesque", url: staticFile("fonts/BricolageGrotesque.woff2"), weight: "200 800" }),
  ])
    .then(() => continueRender(wait))
    .catch((error) => {
      // A missing font is a visible problem (a render with the wrong face), not a reason to lose the render.
      console.error("Could not load a font", error);
      continueRender(wait);
    });
}
