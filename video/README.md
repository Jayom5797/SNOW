# The video package (`@snow/video`)

React components that draw a SNOW tour as video, rendered by [Remotion](https://www.remotion.dev). The same components draw the preview
in the studio (Remotion's Player) and the exported MP4 (Remotion's renderer in `exporter/`). Remotion needs a licence beyond the free
one for companies of more than 3 people; check remotion.dev/license before this is used commercially.

```
npm run studio -w video      # Remotion Studio: the sample tours "TourVideo" and "TourVideoFx", with live editing
npm run typecheck -w video   # tsc --noEmit
```

## How a video is made

```
published tour (database)  --publishedToInput-->  TourInput  --resolveVideo-->  TourVideo  --prepareVideo-->  <TourComposition video={...}/>
 scenes, diagrams, layers,   (published.ts)        recording     (build.ts)       times as heard    (prepare.ts)   (TourComposition.tsx)
 transcripts, fx                                   time          trims and cuts   (timing.ts)       code colours
                                                                 applied
```

Everything between the database and the picture is plain JSON, so a video can be stored, checked (`shared/tour-schema.js`), sent to a
renderer and shown in Remotion Studio. Nothing in a tour is code.

## Where things are

| File | What it draws |
|---|---|
| `TourComposition.tsx` | The whole video: a `TransitionSeries` of scenes, the narration (`Html5Audio`), the backdrop under it and the finishing effects over it |
| `SceneView.tsx` | One scene: behind-layers, then the diagram or the code, then front-layers, then captions; the camera move and motion blur wrap them |
| `DiagramView.tsx` | The diagram as SVG: boxes pop in, connections draw themselves, the highlight in force lights up, the rest dims |
| `CodeView.tsx` | Code steps: lines slide to their new place between steps, the focus lines are lit |
| `LayersView.tsx` | Pictures, text and shapes laid over a scene, with their entrance and exit motion |
| `Captions.tsx` | The line being spoken, in four looks |
| `Backdrop.tsx`, `Finish.tsx` | Moving backgrounds; darker corners, film grain, the light sweep between scenes |
| `presentations.tsx` | Our own transitions (zoom, blur) next to the ones from `@remotion/transitions` |
| `palette.tsx`, `theme.ts` | The colours, and the accent a tour can choose |
| `timing.ts`, `build.ts` | Scene lengths in frames and how a transition overlaps two scenes (checked: the total is the sum of the scenes) |
| `viewer.ts` | Re-exports the studio's own pure rules (layer motion, captions, highlights) so a layer moves the same in the video and in the studio |
| `published.ts` | A published tour -> `TourInput`; only names and values this package knows get through |
| `node.ts` | What the exporter (Node) needs, bundled into one file by esbuild when the image is built |

## Adding a component around it

1. **A new kind of thing on a scene** (for example a new diagram look or a chart): write the component here, take `ms` (time in the scene
   as heard, milliseconds) and draw from that alone. No `Date`, no `Math.random()` without a seed, no state that remembers the previous
   frame, so every frame is the same in the Player and in the render. Mount it in `SceneView.tsx`.
2. **Its data**: add the field to `types.ts` (`InputScene` and `VideoScene`), carry it through `build.ts` (`resolveScene`) and
   `published.ts`, and allow it in `shared/tour-schema.js` (the schema refuses unknown properties, so a new field must be added there
   or the studio will not save it). Add a test beside the schema's.
3. **Something over the whole video** (a lower third, a progress bar): mount it in `TourComposition.tsx` next to `Backdrop` and `Finish`.
   It receives the absolute frame there, so it can run on across scenes.
4. **A new look for a tour**: add a value to `TourFx` (`types.ts`), `FX_*` in the schema, `fxOf` in `published.ts`, and the studio panel
   `frontend/src/components/tours/EffectsPanel.jsx`.
5. **Fonts**: put the file in `public/fonts/` and load it in `fonts.ts`. Without a loaded font, text is invisible in a render. The
   studio needs the same file and an `@font-face` in `frontend/src/styles/app.css`.
6. **Pictures and sound** are addresses (`TourInput.pictures`, `voiceUrl`); the exporter signs them. Never read a file from disk in a component.

Check a change: `npm run typecheck -w video`, then `cd video; npx remotion still src/entry.ts TourVideoFx out/a.png --frame=100` and look at it.

## Cost of effects

Measured on one 18 second video (sample/remotion/15 and 16): darker corners, the light sweep, the slow push-in and the glow cost about
nothing. A moving backdrop or film grain made drawing 1.4 to 2.2 times slower, and light motion blur 3.4 times slower. The exporter
limits the length of a video by what it asks for (`exporter/src/remotion.mjs`, `renderLimit`).

## Known problems

- In the cloud the exporter falls back to the older renderer that screenshots the public page: Remotion's Chrome starts on Lambda but
  does not report its DevTools address within 25 s (exporter log, 2026-12-16). The same image renders correctly in Docker with Lambda's
  limits, so the cause is something in Lambda's sandbox that Docker does not reproduce. See `sample/remotion/00-README.md`.
- The presenter's camera picture and the pointer pen are not drawn by this package. The classic player (`frontend/src/components/tours`) still draws them.
- The classic player and the shared page do not draw the effects (`fx`) either; the video preview in Play all and the MP4 do.
- Code colours: the browser preview uses the small built-in colouring (`tokenize.ts`), the export uses Code Hike's (`prepare-node.ts`), so they can differ a little.


