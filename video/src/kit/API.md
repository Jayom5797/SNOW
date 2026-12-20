The stage is 1920 x 1080 at 30 fps. Import only from "react", "remotion" and "../../../src/kit" (the kit). Write ONE file that exports `Scene`.

Kit (import { ... } from "../../../src/kit"). Everything animates by time in SECONDS (`at`, `over`, `gap`; a value of 5 or more for a delay is a mistake, the whole scene is only 10 seconds), and every piece is a pure function of the frame.

- Screen({ kicker?: string, corner?: string, children })       The whole stage (`corner` is filled in for you as "03 / 08" when the scene is part of a film, so leave it out): dark backdrop, grid, monitor frame, small labels top left and right, progress line. Wrap the scene in it. Children are laid out inside a safe area of 1700 x 884 px (position them with position: "absolute" or flex/grid).
- Reveal({ at?, over?, from?: "up"|"down"|"left"|"right"|"none", style?, children })   Slides and fades children in at `at` seconds.
- Heading({ size?: "display"|"title"|"label", at?, style?, children })   Big text. "display" 120px, "title" 64px, "label" 34px.
- Tag({ tone?: "accent"|"good"|"warn"|"muted", style?, children })     Small mono uppercase label such as "INPUT: BRAIN_MRI.JPG".
- Chip({ tone?, style?, children })                                     A rounded pill for one short fact.
- Panel({ title?: string, at?, style?, children })                      A bordered card. Place and size it with style (position, left, top, width, height). Padding is 28px.
- Picture({ src, aspect, tag?, at?, heat?: { x, y, r, at? }, style? })  A picture in a frame. `aspect` = width / height of the file. `heat` is an animated hot spot (x, y, r in percent of the picture); it is always labelled as an illustration, so only use it when the scene is about where a model looks. Give it a width in style.
- BigNumber({ value: number, decimals?, suffix?, at?, over?, size?, tone?, style? })   A number that counts up.
- Bars({ rows: { label, value (0 to 100 = bar length), text (the real figure shown) }[], at?, gap?, style? })   Bars that fill one after another. `gap` is the delay between two bars in SECONDS (use 0.2 to 0.5, never more than 1). Every row appears: with 5 rows and gap 0.3 the last bar starts 1.2 s after `at`.

Remotion helpers you may also use: useCurrentFrame, useVideoConfig, interpolate, spring, Easing, Img, AbsoluteFill, Sequence.

Design like a product film, not a dashboard of equal boxes. Every scene has ONE hero: the picture at least 45 percent of the stage height, or one figure at 120px or more, or a diagram that fills the width. Supporting facts sit around it and enter after it. Use at most three text sizes. Diagrams are inline SVG or CSS boxes you draw from the real names in the files. Large type: the lowest text on screen is 18px, body 22 to 28px. Give every element room; nothing may touch the frame or run off the stage. Stagger entrances so the eye is led through the scene (title or picture first, then the answer, then the evidence). The scene lasts the length you are told; everything must be on screen and still by 80 percent of it.
