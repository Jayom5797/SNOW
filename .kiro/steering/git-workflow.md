# Git workflow: keep the history clean

Read this before any git command that merges, pushes or resets. It exists because the history was made noisy twice on 2026-12-16
(two extra "Merge" commits on `utsav` that showed as a ladder in the graph). The owner asked that it never happens again.

## The rules

1. **`utsav` never gets merge commits.** Do not run `git merge main` or `git merge origin/main` on `utsav`, not even "to see if it
   conflicts". To test for conflicts without leaving a trace, use one of:
   - `git merge-tree --write-tree main utsav` (prints conflicts, changes nothing), or
   - `git merge --no-commit --no-ff utsav` on `main`, then `git merge --abort`.
2. **`utsav` goes into `main` as ONE squash commit** (`git checkout main; git merge --squash utsav; git commit -F <message file>`). Never
   make a "Merge branch 'utsav'" commit on `main`. Write the message to a file and pass it with `-F`: quotes inside a `-m` message break
   in PowerShell.
3. **Right after the squash is pushed, realign `utsav` with `main`** so the next round of work starts from it and the two never look
   forked:
   ```
   git checkout main
   git branch backup/utsav-before-realign-<date> utsav     # a local safety copy first
   git branch -f utsav main
   git push --force-with-lease=utsav:<old utsav sha> origin utsav
   ```
   Only do this when `git diff --name-only main utsav` is empty (the content is identical, so nothing is lost). `utsav` is a working
   branch, not a shared one; `main` is never force-pushed.
4. **Never rewrite `main`.** No reset, rebase or force push on `main`. Production deploys from it.
5. **Before pushing anything to `main`:** the end-to-end test on preview has passed (`backend/test/import.preview.js`), and after the
   push the production test is run (`ALLOW_PRODUCTION=1`). Deploying the CDK stacks (`cdk deploy`) is done by the owner; ask.
6. Commits that fix one small thing go on `utsav` as normal commits. They are squashed when merged, so their number does not matter.

7. **Standing instruction from the owner (2026-12-26): every time he says "merge" (or "merge it"), squash and merge.** Do rules 2 and 3
   yourself, locally: fast-forward `main` to `origin/main` first, then `git -c merge.ff=true merge --squash utsav` (plain `--squash` fails
   because `merge.ff=only` is set), commit with `-F`, push `main`, realign `utsav`. If he merges a pull request on GitHub himself, he must
   choose "Squash and merge", never "Create a merge commit" (PRs #7, #8 and #9 were merge commits and show as a ladder). After any
   GitHub merge, run `git fetch` and fast-forward local `main` and `utsav` (`git merge --ff-only`) before doing anything else.
8. `vitest` run from the repo root also picks up the copies under `infra/cdk.out/`. Run `npx vitest run shared worker --exclude "**/cdk.out/**"
   --exclude "**/node_modules/**"` (or the `npm test` scripts) so the counts and failures are real.
## Settings in this clone

`git config pull.ff only` and `git config merge.ff only` are set: a plain pull or merge that would create a merge commit fails
instead of making one.
