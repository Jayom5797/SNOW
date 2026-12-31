# Proof: the Amplify skill from the AWS Agent Toolkit

- Installed on 2026-12-07 with `aws agent-toolkit add-skill --skill-name aws-amplify`. The command's output (version 3, installed for Kiro among others) is saved in `Documents/proof-aws-amplify-skill-install.log`. `Documents/` is not in git, so copy the log or a screenshot into the submission.
- Where it was used: hosting on AWS Amplify (`amplify.jsonc`: build, routes, sign-in, database), the migrations in `migrations/`, and the deploy commands (`aws amplifygen3`).
- Still to do by the owner: a screenshot of the installed skill folder `~/.kiro/skills/aws-amplify`.

## Cost, for the article

The app (site, sign-in, database) is on Amplify's free Basic plan. The video worker, the exporter and the AI models run in the same AWS account outside Amplify and are paid for by use, at present from promotional credits. Films measured so far cost about 1 to 3 US dollars each. Check Cost Explorer before quoting a figure.