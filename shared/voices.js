// The made voices a creator can choose (Amazon Polly neural voices, English). One list for the page and the worker, so a
// voice the page offers is a voice the worker accepts, and nothing else is ever sent to the service.
export const AI_VOICES = [
  { id: "Joanna", label: "Joanna, American, female" },
  { id: "Matthew", label: "Matthew, American, male" },
  { id: "Ruth", label: "Ruth, American, female" },
  { id: "Stephen", label: "Stephen, American, male" },
  { id: "Amy", label: "Amy, British, female" },
  { id: "Brian", label: "Brian, British, male" },
  { id: "Kajal", label: "Kajal, Indian English, female" },
];
export const DEFAULT_VOICE = "Joanna";
export const isVoice = (id) => AI_VOICES.some((voice) => voice.id === id);
// A script is at most this many characters. Polly takes 3,000 at once; five minutes of speech is about 4,500, and a scene is at most
// five minutes, so 2,800 keeps every scene under the service's limit and about four minutes of speech.
export const MAX_SCRIPT_CHARS = 2800;
