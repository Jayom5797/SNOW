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

Start the React frontend and Node backend:

```bash
npm run dev
```

- Frontend: http://localhost:5173
- Backend health: http://localhost:5000/api/health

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