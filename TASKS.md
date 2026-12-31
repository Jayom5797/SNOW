# Snow Studio v2 task list

Branch: `utsav`. Status is updated as each item is built and verified.

## Studio features
- [x] Back bar replaces the global navbar on `/studio` and `/snow-studio`
- [x] Editable colors for every layer (swatch, `#HEX`, reset), saved with the video
- [x] FX rack: glow, color grading, RGB split, light sweep, shake, motion blur, grain, vignette, letterbox, easing, keyframes, blend mode (all scenes or one)
- [x] Shot recipe picker (7 recipes)
- [x] Style packs: paper-cut, pixel-world, cel-boil, arena-fps
- [x] Word-synced captions and real audio waveform track
- [x] Scene QA with one-click repair
- [x] Contact-sheet draft review
- [x] Synthesized SFX mix and ffprobe export validation
- [x] Renderer adapter interface (stubs for future lanes)
- [x] Test video: Deadshot.io 60-second trailer
- [ ] Showcase video about Utsav-Singh-35/SNOW under Utsav Singh's account (needs that account signed in)

### Known limits
- Word timing is estimated from pauses in the narration, not from a speech recognizer.
- The arena-fps pack is stylized art drawn in code, not Deadshot.io footage.
- Rack focus blurs the whole frame, orbit drift is camera float, motion blur is a ghost trail, and blend mode applies to the custom overlay only.
- Deployments use the bundled FFmpeg (GPL-3.0 build). A 30s export takes about a minute on preview; 90s videos are not yet tested there.

## Content
- [ ] Full prompts from prompt-motion.com: not imported. Its acceptable use policy forbids scraping and bulk download; needs the owner's written permission (support@prompt-motion.com).

## Cloud and operations
- [ ] Deploy `SnowStudioWorkerPreview` / `SnowStudioWorkerProduction` CDK stacks (needs Docker Desktop running)
- [ ] Ship Nova two-step generation to production (upload skills, connect `snow_nova`, merge `utsav` into `main`)
- [ ] Optional: add `amplifygen3:*` to `SnowGithubDeploy` so GitHub Actions can deploy
- [ ] Optional: remove the unused `snow-studio-storage-025066242516-us-east-1` bucket and `snow_storage` integration
