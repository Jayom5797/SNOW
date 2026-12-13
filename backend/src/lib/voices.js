// The voice ids the API will start a job for. The same list is in shared/voices.js (used by the page and the worker); the API does
// not import from that folder because the deployed API is built from the backend folder alone. backend/test/voices.test.js fails if
// the two lists differ.
export const VOICE_IDS = ["Joanna", "Matthew", "Ruth", "Stephen", "Amy", "Brian", "Kajal"];
export const MAX_SCRIPT_CHARS = 2800;
export const isVoice = (id) => VOICE_IDS.includes(id);