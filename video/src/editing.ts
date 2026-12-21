import { createContext, useContext } from "react";

// How the editor draws a scene. Outside the editor there is no context and a scene is drawn exactly as the export draws it.
//   settled   true while the scene is paused at its start in the editor: every layer is shown in its finished state, nothing is mid
//             motion, and no part of a diagram is dimmed, so there is something to click on and to move.
//   editing   true whenever the editor's own overlay sits over the scene (it is not playing). Layers get the markers the overlay finds
//             them by, and a layer that is not on screen at the playhead is dimmed, not hidden.
export type Editing = { settled: boolean };
export const EditContext = createContext<Editing | null>(null);
export const useEditing = () => useContext(EditContext);
