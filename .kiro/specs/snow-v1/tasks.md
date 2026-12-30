# Tasks: SNOW

Rewritten 2026-12-26. The old list (about 150 lines, many boxes never ticked after the work was done) is kept as `tasks-history.md` for the detail of what was built and measured. This file is the short, honest one.

Deadline: January 15, 2027. Submit by January 14. Scoring is 25% each: Impact, Technical Execution, Communication, Originality.
Work happens on `utsav`. A merge into `main` is one squash commit. Preview end-to-end first, owner or Kiro deploys the worker stacks, production end-to-end after.

## What SNOW is now

A repository becomes a narrated explainer video. The helper plans it (outline, `/create`), builds each scene from what the files say, can lay figure scenes out as designed scenes, an AI voice or the creator's own voice reads it, and it is published as a link or exported as an MP4. The original plan was a recorded walkthrough tour with analytics and maintenance agents. The recorded tour is still there as one way to make a video; the analytics, maintenance and coaching parts were cut (see Cut).

## Done

- **Accounts:** email and password with verification, GitHub sign-in, row level security on every table, account pages, the dashboard, the Library, the Start tour guide.
- **Import and code analysis:** public repositories, text files and pictures, Python in depth, eleven other languages by name, syntax coloring.
- **Tours:** the tour format (schema 2), drafts with conflict detection, a diagram library, layers (text, pictures, shapes), motion, transitions, camera moves, caption styles, undo and redo.
- **Recording:** audio and camera, pointer and pen, voice clean-up, background blur and studio lights (checked only with Chrome's fake camera), transcripts (Amazon Transcribe, English), timeline with trim, cuts and split.
- **Viewing:** the player, the Code Inspector, immutable published versions, links that need no account, timestamped notes from viewers, anonymous counts of where people leave the guide.
- **The helper:** Tour Builder agent, storyboard (`/make`), outline and scene-by-scene build (`/create`) with checks in code (figures must be read, quotes kept, pictures looked at, no repeated pictures, a "left out" note), chat in the studio, prompt-injection tests.
- **Voices:** Amazon Polly voices labelled as AI, a button on the build board that makes every voice.
- **Designed scenes:** a scene written as code by Kimi K3.1, checked in an isolated VPC, run in a sandboxed frame, ask for a change, exported.
- **Export:** MP4 through the exporter Lambda, and the older in-browser capture.
- **Infrastructure:** CDK stacks for preview and production, alarms, a monthly budget alert, row level security tests.
- **Quality:** unit tests in every package, about 50 browser suites, deployed end-to-end tests (62 checks) on preview and production, axe checks on 32 page views.

- **Illustrated films (2026-12-29 and 30):** an illustration kit (37 props, 10 backdrops, 7 materials, a self-drawing line), a principal skill per film, a metaphor and a signature move per scene, the skills' own craft without boilerplate, repository films through the same director (README and file list as evidence, optional repository on `/describe`), up to three of the project's own pictures as scene heroes. On preview and `utsav`; production and the pilot do not have it yet.## Open, in the order to do it

### 0. Next, from the 2026-12-30 work
- [ ] Re-run the repository film with a picture on preview and look at it; then merge to `main`, deploy `SnowWorkerProduction` (needs Docker, see section 78 of the state file), run the production end-to-end test.
- [ ] Build the image pipeline (GitHub Actions or CodeBuild) so a deploy does not need Docker on this PC.
### 1. Housekeeping before the pilot

- [x] CodeTrail renamed to SNOW everywhere (2026-12-26).
- [x] This file, the README and the architecture diagram.
- [x] Status notes at the top of `requirements.md` and `design.md` saying which parts changed.

### 2. What the article and the pilot need

- [x] Anonymous viewer events for published videos (opened, started, finished, seconds watched, where people stopped) and a "Who watched" panel for the owner (migration 20261226120000). Verified on preview by the end-to-end test. The local access test `backend/test/view-counts.local.js` (who can read and write, the cap) is written but has NOT been run: Docker Desktop was paused.
- [x] A cost report: `worker/scripts/cost-report.mjs <backend>` from the stored agent runs, Polly audio length and export render time, to put next to Cost Explorer (designs are tokens only, the Kimi price is not in the table).
- [x] The pilot kit in `docs/pilot/`: plan, consent, questions, invitation, results sheet. The pilot itself still has to be run by the owner.

### 3. Product gaps in the main flow

- [x] Two flows made clear: `/make` (in one go) and `/create` (step by step) now show both ways at the top and link to each other. They were not merged: the start guide, 80 checks of `make.local.js` and the one-go voices belong to `/make`.
- [x] Build reliability: a scene whose build fails tries once more by itself before the person is told. A stronger model was not an option: the only Amazon models in the account are Nova and Ergo, and Claude's credit cover is unconfirmed.
- [x] Facts first: the outline run has `list_figures` (what the documents state, with file and line), and refuses an outline with no stats, result or steps scene when the repository states three or more figures.
- [x] Diagram arrows: rows run back and forth, and an arrow to another row leaves the bottom and arrives at the top, in the editor, the preview and the exported video.
- [ ] More designed-scene pieces: flow of boxes, step grid, figures strip, hero picture with a heat spot. Write the cost per designed scene down.
- [x] Export progress already survives leaving the page (the job is remembered per tour on the device).
- [ ] Export: a list of past exports, music, and the tour's transition between scenes in the exported file.

### 4. The deliverables

- [ ] Demo video, under 3 minutes (made with SNOW itself).
- [ ] Builder Center article, 500+ words, with pilot data and measured cost.
- [ ] Submission: live public URL, README, the Agent Toolkit `aws-amplify` skill proof, category tag `#personal-expression`, submit by January 14.

### 5. Safety, clean-up and checks

- [x] Orphaned files: a daily clean-up in the worker deletes recordings, voices and pictures that have no row and no published version (`worker/src/cleanup.js`, never when the database cannot answer), and exports expire after 14 days. Needs the worker stacks deployed to run; a dry run is `{cleanup: true, dryRun: true}`.
- [ ] Deleting an account from Settings (today it is done by email, and the privacy page says so).
- [x] A privacy notice in plain words at `/privacy`, linked from the footer.
- [ ] A manual pass: screen reader (NVDA or VoiceOver), 200% zoom, keyboard-only use of the studio.
- [ ] A real phone and a real camera (everything so far used an emulated 360 px phone and Chrome's fake camera).
- [ ] Cost Explorer on 2026-12-27: the Bedrock, Polly, Transcribe and exporter lines of Dec 25 and 26, and whether Claude on Bedrock is covered by credits.
- [ ] Kimi K3 goes end-of-life 2027-01-30. The product uses K3.1; check that "Kimi K3.1 Pro" is not a different model id.
- [ ] GitGuardian: mark the old finding from PR #6 as a test credential (a step only the owner can do).

## Parked

- Mood help (`frontend/src/mood-recognition/`): works locally only. The files cannot go into the public repository, and where a build gets them from is undecided.

## Cut (not built, on purpose)

These came from the first plan, a recorded walkthrough with analytics and maintenance agents. They do not fit a video maker and there is no time.

- Comprehension questions and answers (old R12).
- Version comparison and a full insights dashboard (old R10, R12). A small viewer-events page replaces it.
- Confusion markers (old R11). Timestamped notes from viewers and anonymous counts replace them.
- Change check against new commits, Maintenance agent (old R14), Improvement agent and the coaching collection (old R15).
- Embeddable player (old R17).
- Case-study export (old R12).
- Voice cloning and a photo portrait: a made voice means a paid third-party service with consent and storage rules.
- Voice-controlled diagram editing (old R19).
- Lottie files and motion blur in the export.
