# Submission checklist

Deadline: submit by January 14, 2027. Status as of 2026-12-26.

| Item | Status | What is left |
|---|---|---|
| Live public URL | https://snow.amplify.app works | Open it signed out and signed in once more on submission day. Sign-up sends a verification email through a shared sender (100 a day), so give judges a published video link as well, as they need no account to watch |
| Public GitHub repository | **The repository is private today.** `https://github.com/Utsav-Singh-35/SNOW` answers 404 without a login | Make it public. Before that: look at the GitHub secret scanning and GitGuardian findings (old test passwords in early commits were judged harmless, but check), decide on a licence (no `LICENSE` file exists, which means all rights reserved), and check `git ls-files` has no files from `Documents/`, `rough/`, `.secrets/` or `frontend/src/mood-recognition/` (they are ignored, and the mood kit's licence forbids a public repository) |
| README with architecture | Done: `README.md`, architecture diagram in Mermaid | Re-read it once for anything that changed |
| Demo video, under 3 minutes | Script written: `demo-script.md` | Record it, upload it, put the link in the article |
| Builder Center article, 500+ words | Draft written: `article-draft.md`, with gaps marked `[[...]]` | Run the pilot, fill the gaps, publish |
| Real pilot data | Kit written: `docs/pilot/` | Run 3 to 5 sessions, fill `results.csv` |
| Measured running cost | `worker/scripts/cost-report.mjs` | Run it after the pilot, compare with Cost Explorer (the Dec 25 onward lines were not posted yet when last checked) |
| Proof that the Agent Toolkit `aws-amplify` skill was used | Install log exists locally: `Documents/proof-aws-amplify-skill-install.log` | Take the screenshot the hackathon asks for |
| Category tag `#personal-expression` | | Add it to the article |
| Original, unpublished work | | Check the rules once more for what counts as published (the repository and the live site existed before the article) |