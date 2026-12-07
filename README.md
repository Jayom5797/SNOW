# CodeTrail

CodeTrail turns spoken codebase walkthroughs into interactive architecture tours linked to the real code.

## Developer

**Utsav Singh**

## Status

Initial React + Node shell with the CodeTrail hero and 404 experience. Product features are not implemented yet.

## Development

Install dependencies:

```bash
npm install
```

Start Docker Desktop, then start the local Amplify backend (database and sign-in) together with the React frontend and Express API:

```bash
aws amplifygen3 local run
```

- App: http://localhost:3000 (the backend only trusts this origin)
- Local Amplify console: http://localhost:54323
- Express API health: http://localhost:3000/api/health

`aws amplifygen3 local stop` stops the backend and keeps its data. Plain `npm run dev` still starts the frontend on http://localhost:5173 and the API on port 5000, but without the backend.

Sign-in uses email and password with required email verification, plus GitHub. Verification and reset emails land in the local mail catcher at http://localhost:8025.

### Tests

```bash
npm test                          # unit tests
npm run test:rls -w backend       # access rules for every table (needs local run)
npm run test:auth -w backend      # email sign-up, verification, sign-in, reset (needs local run)
npm run test:browser -w backend   # the real pages in Chrome, including a phone screen (needs local run)
```

The last three only run against a local backend. They create temporary users and delete them.

For the current project state, decisions, and next steps, read `.kiro/steering/codetrail-state.md`.

Run tests and the production build:

```bash
npm test
npm run build
```

## Deployment

CodeTrail deploys to AWS Amplify Gen 3 as one app. `amplify.jsonc` holds the build settings. The Amplify Node.js adapter serves the React build from the CDN and sends `/api` requests to the Express server.

The GitHub repository is connected to Amplify:

- A push to `main` deploys to production.
- A push to any other branch, or a pull request, deploys to preview.

To deploy from your machine instead:

```bash
aws sso login --profile codenarrate
$env:AWS_PROFILE = "codenarrate"
aws amplifygen3 deploy                  # preview environment
aws amplifygen3 deploy --env production # production, deploy deliberately
```

A new client-side route needs a rewrite to `/index.html` in the `routes` block of `amplify.jsonc`.

## Branch workflow

- Develop on the `utsav` branch and test locally with `npm run dev`.
- Pushing `utsav` to GitHub deploys it to the preview environment. Push when a feature needs checking on Amplify.
- Merge into `main` only when the work is ready for production. Every push to `main` deploys production.