# Tasks: CodeTrail V1

Deadline: January 15, 2027. Work happens on the `utsav` branch. Push `utsav` to check a milestone on preview; merge into `main` only to deploy production. Each task lists the requirements it covers.

## Week 1 (Dec 8 to 14): Foundations

- [ ] 1. Spikes that settle open design questions
  - [x] 1.1 (decided: Nova Pro for now, revisit with Claude once the Anthropic form is submitted; see spike-results.md) Bedrock model test: run one tool-calling task on the demo repository with Nova Pro and one Claude model; record valid-evidence rate, steps, latency, and cost (R13, R18)
  - [~] 1.2 (load run done, charts for 14:09 to 14:13 IST still to read; see spike-results.md) Measure how Amplify counts compute for a request that waits on I/O (R18)
  - [x] 1.3 (signed reads work on both backends; real Lambda role verified in 3.1, see spike-results.md) Confirm a Lambda role can sign Data API calls to preview and production backend branches (R16)
- [ ] 2. Amplify backend
  - [x] 2.1 Start Docker Desktop; run `aws amplifygen3 local backend add`; restore `routes` and `spa_fallback` in `amplify.jsonc` (R1)
  - [x] 2.2 Configure GitHub sign-in in `backend.auth`, with the GitHub OAuth client secret stored as a backend secret (R1)
  - [x] 2.3 Migrations for repositories, snapshots, snapshot_files, symbols, symbol_edges, jobs, with grants and RLS (R1, R2, R3)
  - [x] 2.4 RLS tests for owner, other user, and anonymous access (R1)
  - [x] 2.5 Email sign-up, sign-in, required email verification, password reset, and pages /signin, /signup, /forgot-password, /reset-password, /verify-email; tests: 	est:auth (22), 	est:browser (31), unit (12) (R1)
  - [ ] 2.6 (preview backend deployed 2026-12-08; GitHub callback, Gmail check and BCU measurement remain) Cloud backend on preview: disable fork PR deploys on preview (ask), set the GITHUB_CLIENT_SECRET backend secret, ws amplifygen3 deploy, add the preview callback to the GitHub OAuth app, run the checks against preview, then measure idle database compute (R1, R18). Do this before pushing utsav.
- [ ] 3. Infrastructure (CDK, preview first)
  - [x] 3.1 (stack CodeTrailWorkerPreview deployed 2026-12-08) S3 bucket, worker Lambda, S3 job trigger, on-failure destination, IAM role, alarms (R18)
  - [x] 3.2 (integration codetrail_preview_data connected; live after the next preview deploy) Connect the bucket to the preview environment with the `s3` integration (R2)
  - [x] 3.3 ($50 a month, stack CodeTrailBudget) AWS Budgets alert on usage before credits (R18)
- [ ] 4. Repository import
  - [x] 4.1 (worker/src: github.js, tarball.js, import-repo.js; hostile-archive tests) Resolve commit, download tarball, enforce limits, store files in S3 and metadata in PostgreSQL (R2)
  - [x] 4.2 (languages.js; Python is the only Deep language, others are Any file until a fixture test exists) Language registry with support levels; tree-sitter WASM loading in the worker (R3)
  - [x] 4.3 (worker/src/analysis/python.js, 8 tests, checked against the demo repo) Python deep analysis: definitions, imports resolved to files, call edges (R3)
  - [x] 4.4 (backend/src/routes/jobs.routes.js, ImportPanel, RepositoryPage) `POST /api/jobs`, job status polling, import page with progress, errors, and retry (R2)
- [x] 5. (verified on preview 2026-12-08 by backend/test/import.preview.js, 25 checks) Milestone: a signed-in user imports the demo repository on preview and browses its files and Python symbols

## Week 2 (Dec 15 to 21): A complete hand-made tour (fallback submission)

- [x] 6. (done 2026-12-08; migrations 20261208205000 and 20261208205100, shared/tour-schema.js, ToursPage, TourEditorPage) Tours and drafts: migrations, tour list, create and delete, tour JSON schema with validation (R5, R9)
- [x] 6a. (done 2026-12-09; migrations 20261209100000 and 20261209100100, hooks/useDiagram.js and useDiagrams.js, pages DiagramsPage and DiagramEditorPage and SceneEditorPage, tests: diagrams.local.js 46, tours-diagram.local.js 59) Diagram library per repository: `diagrams` table with owner RLS, pinned to a snapshot; scenes point at `diagram_id` instead of holding a copy; move existing embedded diagrams into the library; pick an existing diagram for a scene; "change it everywhere" or "make a copy for this scene"; publishing (task 13) freezes copies; warn when a diagram's snapshot differs from the tour's. Do this BEFORE task 7.
- [x] 7. (done locally 2026-12-09; preview and production still to deploy; migration 20261209120000, backend/src/routes/recordings.routes.js, hooks/useRecorder.js, components/tours/RecordPanel.jsx, tests: recording.local.js 51, recorder unit 12, recordings API unit 22) (scope changed 2026-12-09) Recording: scene steps "Diagram" then "Record" (a scene needs a confirmed diagram, `diagram_confirmed`, to record; unlocking warns about highlights). Browser capture of audio, or audio plus camera; 5-minute limit; presigned S3 upload (video cap about 60 MB, 480p or 720p); microphone and camera error messages with audio-only fallback; self-view preview. Presenter layout stored in the scene as `presenter: {shape: round | rounded | rectangle, corner: top-left | top-right | bottom-left | bottom-right | side, size: small | medium | large, mirror}` and applied by the player, so it can change without re-recording. `recording: {id, duration_ms, kind: audio | video | ai}`. Tour-level default layout, per-scene override. Camera is off by default. (R4)
- [x] 8. (done 2026-12-09, English only; Amazon Transcribe synchronous API TranscribeAudio from the worker, table transcripts migration 20261209140000, worker/src/transcribe*.js, components/tours/TranscriptPanel.jsx; real run on preview: 28 words in 8.9 s; tests: worker 74, recording.local.js 67) Transcription: worker `transcribe_scene`, word timestamps, processing state, transcript correction (R4)
- [x] 9. (done 2026-12-09: nodes, edges, references, autosave, and narration-timed highlights through components/tours/HighlightEditor.jsx) Diagram editor with React Flow: nodes, edges, references, narration-timed highlights, autosave (R5, R6)
- [x] 10. (done 2026-12-09; components/tours/ReferencePicker.jsx, lib/diagram.js checkRange) Code references: symbol picker, line ranges, validation against the snapshot (R6)
- [x] 11. (done locally 2026-12-09; components/tours/TourPlayer.jsx, hooks/useTourPlayback.js and useMediaClock.js, lib/playback.js, HighlightEditor, route /tours/:id/preview for the owner; the public viewer page comes with task 13; tests: player.local.js 34, playback unit 9) Tour player: synchronized audio, transcript, captions, highlights, scene navigation, keyboard and mobile support (R7)
- [x] 12. (done 2026-12-09; components/tours/CodeInspector.jsx, lib/inspector.js, wired into TourPlayer; code is shown with the existing highlight.js view instead of Shiki; the public GET /api/files for anonymous viewers comes with task 13; tests: player.local.js 59, inspector unit 11) Code Inspector: `GET /api/files`, Shiki highlighting, dock, float, drag, resize, maximize, mobile bottom sheet, resume (R8)
- [x] 13. (done locally 2026-12-09; migration 20261209160000 tour_versions plus publish_tour, get_published_tour, published_media_info, published_file_info, recording_is_published; backend/src/routes/public.routes.js; shared/publish-checks.js; PublishPanel, PublicTourPage at /t/:slug; tests: versions.local.js 38, publish.local.js 40, publish-checks unit 9, public routes unit 10) Publishing: pre-publish checks, visibility, immutable versions, share URL (R9, R10)
- [ ] 14. (IN PROGRESS 2026-12-09: the structure is CREATED in the production account 500utsavsingh@gmail.com at https://codetrail.amplify.app/tours/674a627d-fdde-4d30-889e-755b43c7f124 (Alemeno-Assignment imported there with worker/scripts/import-for-user.mjs, then seeded); the account does not exist on preview; the five diagrams and scenes are created by worker/scripts/seed-demo-tour.mjs from the real symbols of the imported Alemeno repository; what remains is the user's narration of five scenes, then publishing and a check on preview) Milestone: the five-scene demo tour plays end to end on preview without AI

## Week 3 (Dec 22 to 28): Tour Builder Agent

- [x] 15. (done 2026-12-10, real Bedrock verified) Agent loop: Bedrock Converse with tools, limits, cancellation, audit records (R16)
- [ ] 16. Read tools over snapshot data and the `propose_scene` write tool with validation (R13, R16)
- [ ] 16a. (added 2026-12-09) AI diagram generation: `propose_diagram` tool; every node must reference code that exists; result lands in the library as a draft, edited with the normal editor and accepted by the user; per-user daily cap on generations
- [x] 17. (done locally 2026-12-10; accept or reject, then edit in the diagram editor) Agent run review page (R13)
- [x] 18. (done 2026-12-10) Prompt-injection test: a fixture file with hostile instructions must not change agent behavior (R16). worker/test/agent-injection.test.js (17 tests, a model that obeys) and worker/scripts/try-injection.mjs (real model).
- [ ] 19. Symbols-level languages: fixture repositories and tests, added one language at a time (R3)
- [ ] 20. Milestone: the agent drafts the demo tour with valid evidence for every node, and the draft is approved into a tour
- [ ] 20a. (added 2026-12-09) Chat to tour: the user states requirements in a chat; the agent drafts scenes with diagrams, code references and a narration script per scene; the user reviews and edits before anything is saved
- [ ] 20b. (added 2026-12-09) AI narration: Amazon Polly voice chosen from a list, word and viseme speech marks stored with the scene (`recording.kind = ai`), highlights placed automatically from word timings, no Transcribe needed. Stylized animated avatar in the player driven by visemes. Always labeled "AI narration". Verify per-voice viseme support in the Polly docs before building.
- [ ] 20c. (optional, only if time remains) The user's own photo as a gently moving portrait driven by the voice. Consent checkbox required, labeled as AI, own photo only. NOT planned: photoreal lip-synced video of a real person, voice cloning.

## Week 4 (Dec 29 to Jan 4): Evidence and maintenance

- [ ] 21. Viewer events through a rate-limited database function; confusion markers (R11, R12)
- [ ] 22. Comprehension questions with confirmed answers (R12)
- [ ] 23. Insights page and version comparison with sample sizes (R10, R12)
- [ ] 24. Change check: import the latest commit, classify each reference, deterministic re-matching (R14)
- [ ] 25. (CUT candidate 2026-12-09: drop first if the schedule slips) Maintenance Agent for references code could not match; proposals into a new draft (R14)
- [ ] 26. Milestone: a renamed function in a test branch of the demo repository produces an approved reference fix

## Week 5 (Jan 5 to 11): Improvement and the pilot

- [ ] 27. (CUT candidate 2026-12-09: drop first if the schedule slips) Coaching collection: 5 to 10 licensed sources with metadata, chunked and embedded with pgvector (R15)
- [ ] 28. (CUT candidate 2026-12-09: drop first if the schedule slips) Improvement Agent with cited, labeled suggestions (R15)
- [ ] 29. (CUT candidate 2026-12-09: drop first if the schedule slips) Embeddable player (R17)
- [ ] 30. Case-study export from collected data (R12)
- [ ] 31. Pilot with 3 to 5 developers: tasks, questions, a revision, a second round
- [ ] 32. Production: CDK stack for production, connect its bucket, deploy `main` after a checked preview
- [ ] 33. Stretch goal if every task above passes: voice-controlled diagram editing (R19)
- [x] 33f. (done locally 2026-12-09, from the user's own test recording: "add features like pointer markers ... to annotate on the screen using the mouse cursor") Pointer, click ripples and pen strokes recorded with a scene and replayed in the player and on the public page; table recording_annotations (migration 20261209180000), lib/annotations.js, AnnotationCapture and AnnotationLayer, test:pointer 29, annotations unit 12
- [ ] 33a. POLISH (requested by the user 2026-12-09, do after the features above work end to end): redo the scene creation and diagram editor experience. The user is not happy with it. First ask what exactly feels wrong, then fix it. Candidates: a first-run guide, auto layout, quicker node creation on the canvas, templates, a better node and edge look, bigger canvas, clearer reference chips on nodes. Keep it keyboard and phone friendly and keep `tours-diagram.local.js` passing.

## Week 6 (Jan 12 to 15): Submission

- [ ] 33b. DASHBOARD REDESIGN (requested 2026-12-09: "messy, congested, no clear instructions"). Make the dashboard a home with one next step: a "Start here" checklist (import a repository, draw a diagram, record a scene, publish), a Continue row for the last tour, tours and repositories as cards with status, account details moved to Profile. DESIGN DECISION (user, 2026-12-09): follow the Descript dashboard layout, https://www.saasui.design/pattern/dashboard/descript , with CodeTrail's current color theme (warm near-black, cream text, flame accent). Other references: Loom screens https://www.saasui.design/application/loom , empty states https://www.saasframe.io/blog/saas-empty-state-design-examples . Do it after the main features, before the demo video, since the demo shows this screen.
- [ ] 33c. (resources given 2026-12-09, see section 23 of .kiro/steering/codetrail-state.md) Write design.md from the anti-slop repository, then apply it with the Descript-style dashboard (33b), orbs for the avatar, loaders and voice indicator, and a logo font only after its license is confirmed.
- [ ] 33d. TOUR BOARD (requested 2026-12-09, after the core features): replace the linear scene list with a board like Floto's room canvas (screenshot given by the user): scenes are cards on a zoomable canvas (React Flow, already installed), each showing its diagram thumbnail, a recording badge and its transcript start, connected by lines that show the order. Playback order follows the connected chain. Include a Fit all control, zoom, a side panel for the selected scene (diagram, record, transcript, highlights) and a "what is new" or tips card. Keep keyboard and phone paths (the scene list stays as the accessible alternative).
- [x] 33g. (done locally 2026-12-10, from the user's Vibe Movie editor example) Tour timeline (clips, trim, split, reorder, snap, zoom) and undo/redo in the tour, scene and diagram editors. Not copied: multi-track layers, export to video, AI button. See state notes section 30.
- [x] 15a. Bedrock permission (preview deployed, production pending), agent access tests, try-agent script.
- [x] 33j. (done 2026-12-10) Sign-in and sign-up in a split layout (form on the left, picture panel with three slides on the right, from the user's StartupDeck screenshot): components/auth/AuthShowcase.jsx, own drawings, no numbers or quotes; hidden on phones. Test: backend/test/auth-ui.local.js (15).
- [x] 35a. (done 2026-12-10) Stage as the main workspace: edit the diagram on the stage, contextual bar above the canvas for what is selected (node, connection, diagram), easy node adding (button, double-click, drag out of a node onto empty space), code references from a panel over the canvas, shared-diagram note and copy, Start a diagram. components/studio/StageWorkspace.jsx; test backend/test/stage-edit.local.js (24).
- [x] 35b. (done 2026-12-10, local only, see notes section 37) IMAGE LAYERS (user request 2026-12-10): import an image and place it on a scene (move, resize, opacity, from-to time, a Media track on the timeline), shown in the player and on published tours. Needs an assets table and upload route like recordings, a storage key, publish_tour copying asset facts, a public asset route, publish checks, and the player drawing layers. Plan in the state notes section 36.
- [ ] 34. PROMO VIDEO MAKER (user request 2026-12-10; reference video rough/WhatsApp Video 2026-12-10 at 7.53.52 PM.mp4, a 35 s light-theme motion graphic with big bold headlines, rounded white cards that slide in, a progress bar, a cursor, no voice). Build the hackathon demo video (under 3 minutes) the same way: scenes written as small HTML/React pages with timed animation, rendered frame by frame with headless Chrome and joined with ffmpeg (both are installed), optional voice-over from Amazon Polly (task 20b) or the user's own narration, captions from our transcript tools. Scenes: the problem, record once, every box points at real code, viewers need no account, the AI Tour Builder, how it is built on Amplify. Keep it honest: only real screens and real numbers from our own runs.
- [x] 33h. (ALL THREE STAGES DONE 2026-12-10; the remaining reference ideas not built are listed in the state notes) EDITOR-STYLE UI (STAGE 1 DONE 2026-12-10: wide layout, top bar, rail, scene list, stage with the selected scene's diagram, full-width timeline, one shared selection. TODO stage 2: timeline tracks Highlights, Captions (word chips), Narration waveform, eye and mute toggles. TODO stage 3: right assistant panel with next-step cards.) (user request 2026-12-10, from a screenshot of the OrionEdits editor; do it as the "update the task UI" job, after the transcript features 33i and task 18). Make the tour editor look and work like a video editor, in our colors and with the antislop rules:
    - Layout of the reference: a thin header (home, project tab, aspect/format, Export, theme); a narrow icon rail on the far left; a Library panel beside it (search, add, thumbnails); a large center stage with a Fit control; a right side assistant panel (chat box, "worked for 4m", a result summary, and "Next steps" cards such as Add captions, Cut the pauses, Make it shorter); a bottom timeline taking the full width.
    - Timeline of the reference: toolbar row (time readout, split, trim, delete, snap, markers, play controls, zoom slider), a ruler, and one labelled track per layer with eye and speaker toggles: Captions (one chip per word), Graphics (labels), Video (clips with thumbnails), Music (waveform).
    - Map to CodeTrail: Library = the tour's scenes, diagrams, recordings; stage = the player with the diagram and face layout; right panel = the Tour Builder and chat-to-tour (tasks 17, 20a) with next-step cards (Suggest highlights, Cut pauses and fillers, Add a scene); timeline = our TourTimeline (task 33g) with tracks Scenes, Highlights, Captions (words), Narration (waveform), and Pointer. Keep the keyboard route for everything and phone layout (panels become tabs).
    - Not copied: music, sound effects, motion graphics, export to video, their branding or exact look.
    - Reference image: the user's screenshot in the chat of 2026-12-10 (not saved in the repo).
- [x] 33i. (done 2026-12-10, from the OrionEdits and Etheron pages) Transcript features: suggest highlights from what the narrator says, cut pauses and filler words (non-destructive `cuts` on a scene), word-by-word captions. See state notes section 32.
- [ ] 33e. TIMESTAMPED FEEDBACK (idea from the BeatCanvas brief the user shared, adapted to CodeTrail): viewers and guests can pin a comment to a scene at a moment ("this explanation is confusing at 0:42"), shown as markers on the player timeline. This is the confusion-marker work of task 21 plus guest links from task 13. Real-time pins (appearing in another window within about 3 seconds) are possible by polling; true push needs a different service and is not planned.
- [ ] 34. Feature freeze; fix bugs from the pilot
- [ ] 35. Demo video under 3 minutes
- [ ] 36. Builder Center article of 500+ words with real pilot data and measured running cost
- [ ] 37. Submission checklist: live public URL, repository README, Agent Toolkit proof, category tag, video, article
- [ ] 38. Submit by January 14
