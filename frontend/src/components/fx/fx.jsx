// The motion and light effects from Libraries.dev (MIT, Jakub Antalik), in the few places they say something:
//   Beam       a glow that rides a card's border while someone is typing or something is being made
//   Working    a glow along the bottom edge that gathers into a travelling beam while work is in progress
//   VoiceGlow  the same glow, but it rises and falls with a voice level (the recorder)
//   Bot        the helper's face (the chat, the finished video)
// Each library draws on a canvas, pauses offscreen and stills itself for "reduce motion", so a person who asks for no
// motion gets none. They only decorate: every control they sit around works without them.
import { forwardRef } from "react";
import { BorderBeam } from "border-beam";
import { BotAvatar } from "bot-avatars";
import { VoiceBeam } from "voice-glow";
import { VoiceRing } from "voice-ring";

// VoiceBeam hands its own props (such as `processing`) to the element it wraps. A plain div would put them on the page and React
// would warn, so the wrapped element is this one, which keeps them to itself.
const Host = forwardRef(function Host({ processing: _processing, level: _level, ...rest }, ref) {
  return <div ref={ref} {...rest} />;
});

// While work is in progress the glow swells and settles on its own, about once every two seconds. The library's own `processing` mode
// is not used: in version 0.5.0 it puts a `processing` attribute on a page element, which React warns about.
const still = () => 0;
const breathing = () => 0.45 + 0.3 * Math.sin(performance.now() / 320);

/** A glow along the border of one card. `active` false stops it. The child should have its own border radius and background. */
export function Beam({ active = true, strength = 0.6, size = "md", colorVariant = "colorful", children }) {
  return (
    <BorderBeam size={size} colorVariant={colorVariant} strength={strength} active={active} theme="dark">
      {children}
    </BorderBeam>
  );
}

/** A glow along the bottom of one card that travels while `working` is true and rests otherwise. */
export function Working({ working = false, type = "default", children }) {
  return (
    <VoiceBeam type={type} level={working ? breathing : still} theme="dark" colorVariant="colorful" strength={working ? 0.85 : 0} active={working}>
      <Host>{children}</Host>
    </VoiceBeam>
  );
}

/** A glow along the bottom of one card that follows a voice. `level` is a function that returns 0 to 1 and is read every frame. */
export function VoiceGlow({ level, active = true, type = "default", children }) {
  return (
    <VoiceBeam type={type} level={level} theme="dark" colorVariant="colorful" strength={active ? 0.9 : 0} active={active}>
      <Host>{children}</Host>
    </VoiceBeam>
  );
}

const MOODS = { idle: "default", working: "working", asleep: "sleeping" };
/** The helper. `mood` is idle, working or asleep; `kind` picks the shape (each helper keeps its own). */
export function Bot({ mood = "idle", kind = "clover", size = 48, label }) {
  return (
    <span className="bot" data-mood={mood} title={label}>
      <BotAvatar type={kind} state={MOODS[mood] ?? "default"} size={size} face="mouth" theme="dark" />
    </span>
  );
}
/** A small ring of light that leans into a voice. `level` is a function that returns 0 to 1; `state` is idle, listening, speaking or processing. */
export function Ring({ level, state = "idle", size = 40 }) {
  return (
    <span className="ring" aria-hidden="true">
      <VoiceRing size={size} state={state} level={level} theme="dark" hoverBend={false} />
    </span>
  );
}
