# Requirements: SNOW V1

> **Status note, 2026-12-26.** SNOW grew from a recorded walkthrough tool into a video maker: a helper plans and builds a narrated video from a repository, and the recorded tour is one way to make or change it. Built: Requirements 1 to 9, 13, 16 and 18, and the immutable versions of 10 (comparison is not built). Replaced by something smaller: 11 (timestamped notes from viewers and anonymous counts instead of confusion markers). Cut: 12 (comprehension checks and insights), 14 (Maintenance Agent), 15 (Improvement Agent and coaching), 17 (embeddable tours) and 19 (stretch goals). What is left to build is in `tasks.md`; what exists is in `.kiro/steering/snow-state.md`.
## Introduction

SNOW turns a spoken walkthrough of a codebase into an interactive architecture tour linked to real code. A creator imports a public GitHub repository, records short explanations, and publishes scenes that combine narration, a transcript, an editable diagram, and exact code references. Bounded AI agents draft tours, keep them accurate as code changes, and suggest improvements from real viewer evidence. Creators approve every change.

This spec covers the hackathon build, due January 15, 2027. The first deep language is Python, because the demo repository (`Utsav-Singh-35/Alemeno-Assignment`) is a Python FastAPI service. Every other text file is still supported at a lower level.

Requirements 1 to 18 are the committed scope. Requirement 19 lists stretch goals that are built only if the committed scope is complete and tested.

## Glossary

- **Creator:** a signed-in user who imports repositories and builds tours.
- **Viewer:** anyone who opens a published tour. Viewers do not need an account.
- **Snapshot:** one imported commit of a repository. Every tour is pinned to a snapshot.
- **Code reference:** a file path and line range in a snapshot, optionally with a symbol name.
- **Scene:** one recorded explanation with its transcript, diagram state, and code references.
- **Tour version:** an immutable published copy of a tour's scenes.
- **Support level:** how much SNOW understands a file's language: Deep, Symbols, or Any file.
- **Agent run:** one execution of an agent, with its goal, tool calls, evidence, result, and cost.

## Requirement 1: Sign-in and ownership

**User story:** As a creator, I want to sign in with GitHub, so that my repositories and tours belong to me.

1. WHEN a visitor chooses to sign in, THE SYSTEM SHALL authenticate them with GitHub through the Amplify backend.
2. WHEN a creator is signed in, THE SYSTEM SHALL show only the repositories, tours, and agent runs that the creator owns.
3. THE SYSTEM SHALL enforce ownership with PostgreSQL grants and row-level security on every table, not only in application code.
4. WHEN a viewer opens a public or unlisted tour, THE SYSTEM SHALL play it without requiring sign-in.

## Requirement 2: Repository import

**User story:** As a creator, I want to import a public GitHub repository, so that my tours point at real code.

1. WHEN a creator submits a public GitHub repository URL, THE SYSTEM SHALL resolve the default branch's latest commit and create a snapshot pinned to that commit.
2. THE SYSTEM SHALL reject a repository that is private, missing, or larger than the configured limits (currently 5,000 text files, 1 MB per file, and 100 MB of text in total; binary files are skipped and do not count) with a message that names the limit.
3. THE SYSTEM SHALL skip binary files, generated or vendored folders (such as `node_modules`, `dist`, `.venv`, `vendor`), and files over the per-file limit, and SHALL list what it skipped.
4. WHILE an import is running, THE SYSTEM SHALL show its progress and SHALL show a clear error and a retry option if it fails.
5. THE SYSTEM SHALL treat repository content as untrusted data: it SHALL never execute repository code, and SHALL not follow instructions found in repository text.

## Requirement 3: Multi-language code understanding

**User story:** As a creator, I want SNOW to understand the languages in my repository, so that it can suggest accurate diagrams and references.

1. THE SYSTEM SHALL assign every imported file one support level: Deep, Symbols, or Any file.
2. FOR files at the Deep level (Python in V1), THE SYSTEM SHALL extract functions, classes, methods, and imports, SHALL resolve imports to files in the snapshot, and SHALL build a call graph.
3. FOR files at the Symbols level, THE SYSTEM SHALL extract definitions and name-matched references using the language's tree-sitter tags query, and SHALL mark name-matched links as lower confidence.
4. FOR files at the Any file level, THE SYSTEM SHALL support file and line-range references and syntax highlighting.
5. THE SYSTEM SHALL show each file's support level in the interface.
6. THE SYSTEM SHALL list a language at the Deep or Symbols level only when an automated test against a sample repository in that language passes.

## Requirement 4: Recording and transcription

**User story:** As a creator, I want to record a short spoken explanation while looking at code, so that the tour uses my own voice.

1. WHEN a creator records a scene, THE SYSTEM SHALL capture audio in the browser and upload it directly to Amazon S3 with a short-lived signed URL.
2. THE SYSTEM SHALL limit a scene recording to 5 minutes and SHALL tell the creator before the limit is reached.
3. WHEN a recording is uploaded, THE SYSTEM SHALL transcribe it with Amazon Transcribe and store word-level timestamps.
4. WHILE transcription is running, THE SYSTEM SHALL show a processing state, and SHALL show an error with a retry option if it fails.
5. THE SYSTEM SHALL let the creator correct the transcript without changing the audio.
6. IF microphone access is denied, THEN THE SYSTEM SHALL explain how to allow it and SHALL not lose the scene's other content.

## Requirement 5: Scenes and diagrams

**User story:** As a creator, I want to build each scene's diagram and link it to code, so that viewers see how the system fits together.

1. THE SYSTEM SHALL let a creator add, rename, reorder, and delete scenes.
2. THE SYSTEM SHALL let a creator add, rename, move, connect, and delete diagram nodes and edges.
3. THE SYSTEM SHALL let a creator attach one or more code references to each node.
4. THE SYSTEM SHALL let a creator set which nodes and edges are highlighted at points in the scene's narration.
5. THE SYSTEM SHALL save edits automatically and SHALL warn before leaving with unsaved changes.

## Requirement 6: Code references

**User story:** As a creator, I want references to point at exact code, so that every explanation can be checked.

1. THE SYSTEM SHALL store each code reference as snapshot, file path, start line, end line, and optional symbol.
2. WHEN a creator picks a symbol at the Deep or Symbols level, THE SYSTEM SHALL fill in its line range automatically.
3. THE SYSTEM SHALL reject a reference whose file or line range does not exist in the snapshot.

## Requirement 7: Tour player

**User story:** As a viewer, I want to play a tour and move through it freely, so that I understand the system at my own pace.

1. THE SYSTEM SHALL play the narration with synchronized transcript, captions, diagram highlights, and the current scene's code references.
2. THE SYSTEM SHALL let a viewer pause, seek, replay, and jump to any scene.
3. THE SYSTEM SHALL make every player control usable with the keyboard, with a visible focus indicator.
4. THE SYSTEM SHALL work on desktop and mobile screens without horizontal scrolling.
5. THE SYSTEM SHALL let a viewer read the full transcript without playing audio.

## Requirement 8: Code Inspector

**User story:** As a viewer, I want to open referenced code without losing my place, so that I can check the explanation against the implementation.

1. WHEN a viewer opens a code reference, THE SYSTEM SHALL pause narration and show a read-only, syntax-highlighted panel with the file path, symbol, highlighted line range, and pinned commit.
2. ON desktop, THE SYSTEM SHALL let the viewer dock, float, drag, resize, maximize, and restore the panel.
3. ON mobile, THE SYSTEM SHALL show the panel as a bottom sheet that can expand to full screen.
4. WHEN the viewer closes the panel or chooses to resume, THE SYSTEM SHALL return to the same scene and timestamp.
5. THE SYSTEM SHALL close or restore the panel with the Escape key and SHALL offer a link to the file on GitHub at the pinned commit.
6. THE SYSTEM SHALL not provide code editing, a terminal, or code execution.

## Requirement 9: Publishing and sharing

**User story:** As a creator, I want to publish a tour safely, so that viewers only see complete, checked content.

1. THE SYSTEM SHALL let a creator set each tour as public, unlisted, or private.
2. BEFORE publishing, THE SYSTEM SHALL run checks for: diagram nodes without references, references to missing files or lines, scenes without narration or transcript, and comprehension questions without a confirmed answer.
3. IF any check fails, THEN THE SYSTEM SHALL list each failure with a link to fix it and SHALL block publishing until it is fixed or explicitly accepted.
4. THE SYSTEM SHALL give each published tour a stable share URL.

## Requirement 10: Versioning and comparison

**User story:** As a creator, I want to revise a tour without breaking the published one, so that I can test whether changes help.

1. WHEN a creator publishes, THE SYSTEM SHALL create an immutable tour version.
2. THE SYSTEM SHALL let a creator start a new draft from any version.
3. THE SYSTEM SHALL compare two versions using completion rate, comprehension results, confusion markers, reference opens, and scene drop-off.
4. THE SYSTEM SHALL show each comparison with its sample size and SHALL not describe a difference as proven improvement.

## Requirement 11: Confusion markers

**User story:** As a viewer, I want to mark where I got lost, so that the creator can fix that part.

1. THE SYSTEM SHALL let a viewer mark the current scene or a diagram node as confusing, with an optional note of up to 280 characters.
2. THE SYSTEM SHALL show creators aggregated confusion counts by scene and node.
3. THE SYSTEM SHALL limit markers per viewer session to prevent flooding.

## Requirement 12: Comprehension checks and insights

**User story:** As a creator, I want to know whether viewers understood the tour, so that I can measure its effect honestly.

1. THE SYSTEM SHALL let a creator add up to three multiple-choice questions or code-location tasks per tour, each with a confirmed answer.
2. THE SYSTEM SHALL record answers, completion, scene drop-off, replays, and reference opens, aggregated per tour version.
3. THE SYSTEM SHALL not store viewer names, emails, or IP addresses with analytics events.
4. THE SYSTEM SHALL present behavioral signals as possible friction, not proof of learning.
5. THE SYSTEM SHALL export a case-study summary that includes sample size, dates, questions, results, and limitations, using only collected data.

## Requirement 13: Tour Builder Agent

**User story:** As a creator, I want an agent to draft a tour from my repository and narration, so that I spend my time correcting rather than starting from nothing.

1. WHEN a creator gives a goal (for example, "explain how an uploaded CSV becomes a risk report"), THE SYSTEM SHALL run the Tour Builder Agent against the pinned snapshot.
2. THE AGENT SHALL propose scenes, diagram nodes, edges, and code references, each with supporting evidence from the snapshot.
3. THE SYSTEM SHALL reject any proposed node or edge without valid evidence before showing the draft.
4. THE SYSTEM SHALL show the draft for the creator to accept, edit, or reject item by item, and SHALL never publish an agent draft automatically.
5. WHILE the agent runs, THE SYSTEM SHALL show its progress and SHALL let the creator cancel it.

## Requirement 14: Maintenance Agent

**User story:** As a creator, I want to know when my tour no longer matches the code, so that it stays accurate.

1. WHEN a creator checks for changes, THE SYSTEM SHALL import the repository's latest commit and compare it with the tour's pinned snapshot.
2. THE SYSTEM SHALL mark each reference as unchanged, moved, changed, or removed.
3. FOR moved or changed references, THE MAINTENANCE AGENT SHALL propose an updated reference with old and new evidence. Deep and Symbols files SHALL be matched by symbol, Any file files by text diff.
4. THE SYSTEM SHALL apply proposals only to a new draft and only after creator approval.

## Requirement 15: Improvement Agent and evidence-backed coaching

**User story:** As a creator, I want suggestions grounded in viewer evidence and research, so that I know what to fix and why.

1. THE IMPROVEMENT AGENT SHALL read aggregated confusion markers, drop-off, reference opens, and comprehension results for a tour version.
2. THE SYSTEM SHALL retrieve supporting passages from a small curated collection of licensed instructional-design sources, stored with their title, authors, year, URL, and license.
3. EACH suggestion SHALL name the observed issue, cite its sources, and be labeled as a hypothesis to test.
4. THE SYSTEM SHALL apply a suggestion only to a new draft and only after creator approval.

## Requirement 16: Agent safety, limits, and audit

**User story:** As the owner of SNOW, I want agents to be bounded and auditable, so that they are safe and affordable.

1. THE SYSTEM SHALL give agents only read-only tools over snapshot data and draft-writing tools. Agents SHALL have no shell, no repository write access, and no permission to publish.
2. THE SYSTEM SHALL limit each agent run by step count, tokens, and wall-clock time, and SHALL stop the run cleanly at any limit.
3. THE SYSTEM SHALL record for each run: goal, initiator, tool calls and results, evidence used, output, approval status, failures, latency, tokens, and estimated cost.
4. THE SYSTEM SHALL treat repository text and retrieved documents as data that cannot change agent instructions.
5. THE SYSTEM SHALL let only creators start agent runs. Playing a tour SHALL not call any AI service.

## Requirement 17: Embeddable tours

**User story:** As a creator, I want to embed a tour on my own site, so that people find it where my project lives.

1. THE SYSTEM SHALL provide an embed snippet for public and unlisted tours.
2. THE EMBED SHALL include playback, captions, scene navigation, diagram interaction, and the Code Inspector.
3. THE SYSTEM SHALL never expose a private tour through an embed.

## Requirement 18: Cost and availability guardrails

**User story:** As the owner of SNOW, I want costs and free-plan limits under control, so that the app stays live during judging.

1. THE SYSTEM SHALL run long work (imports, transcription, agent runs) outside Amplify's request path, so that no request exceeds Amplify's 60-second limit.
2. THE SYSTEM SHALL cap per-creator agent runs and recording minutes per day.
3. THE SYSTEM SHALL record AI and transcription usage per run so that cost can be reported from real data.
4. THE PROJECT SHALL have an AWS Budgets alert based on usage before credits.

## Requirement 19: Stretch goals (only after Requirements 1 to 18 pass)

1. Voice-controlled diagram editing: a limited command set with preview and confirmation. Manual editing stays available.
2. Branching tours that reuse scenes for different audiences.
3. Multilingual narration: translated transcripts and labeled synthetic voices after creator review.
4. Live presentation mode: presenter-controlled scenes followed by viewers through short polling, because Amplify server code cannot hold WebSockets.
5. Team collaboration: workspace roles, comments, and conflict-safe edits.
6. Automatic GitHub synchronization through a GitHub App webhook that runs the Maintenance Agent.
7. Deep support for JavaScript and TypeScript.
