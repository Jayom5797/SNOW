# Builder Center article: draft

Text in double square brackets is a gap that only the pilot or the final measurements can fill. Do not publish with a gap left in. Everything else was measured or read from the code in December 2026.

Category tag: `#personal-expression`. Title idea: **"I taught a helper to explain code, then wrote the checks that stop it from inventing things"**

---

## The problem

When I want to show someone what a repository does, I have two choices: write a README nobody reads, or record a screen share that is out of date a week later. A video made by an AI model would be fast, but I could not trust it. A model that writes about code will invent a number, name a file that is not there, or describe a dashboard the project never had. SNOW is my attempt at the third choice: a helper that makes the video, with checks in code that stop it from saying things the repository does not say.

## What it does

You paste a public GitHub repository. A worker reads the code and the pictures. You write what the video is for, and the helper proposes an outline, including a short note on what your brief asked for that the repository cannot show. You change the outline and confirm it. Each scene is built on its own, with a diagram whose boxes point at real lines, a real function, a picture from the repository, or a card of figures. A figure scene can be laid out as its own designed scene, written as code by a model. An AI voice reads the scripts, or you record your own. You edit everything in a studio, publish a link that needs no account, and export an MP4.

## How it is built on AWS

- **AWS Amplify Gen 3** hosts the React app and an Express API, and provides sign-in (email and GitHub), the Data API and a PostgreSQL database with row level security. Viewers of a published link have no account and no access to any table.
- **AWS Lambda** does the long work, because Amplify server code stops after 60 seconds: the import and code analysis, the agent runs, voices, designed scenes, and the MP4 export (a container with Chromium, Remotion and ffmpeg). A second function, in a VPC with no route out, draws and measures the code a model wrote before it is ever shown.
- **Amazon S3** holds code snapshots, recordings and exports. A job file written to S3 starts the worker.
- **Amazon Bedrock** runs the models (Amazon Nova for the helper, Kimi for designed scenes), **Amazon Polly** makes the voices and **Amazon Transcribe** writes transcripts of recordings.
- **AWS CDK** defines everything that Amplify does not manage, for a preview and a production environment, with alarms and a monthly budget alert.

## What the checks caught

The interesting part of this project is what went wrong in real runs, because each one became a rule in code:

- The helper wrote a result card with "98.50%" for a scan. The number was in no file it had read. Now every figure on screen has to appear in a file the helper read, as a whole number.
- A builder explained its own gap on screen: "The repository does not provide specific predictions." Now words about the repository or the scene are refused.
- The outline chose a picture called `footer.png` as "the dashboard". It was a black square. Now the helper must look at a picture before it can choose it, and two scenes cannot show the same picture.
- A scene was labelled "Grad-CAM heatmap" over a calibration chart. Now the scene builder must look at the picture and name what it is.
- A model-written scene crashed in the browser because it ran before its pictures had loaded. The scene now waits, and a missing picture is a blank stand-in.
- The data API's firewall refused any request containing `../` or an HTML tag, which is what code looks like. A scene's code is stored as base64.
- [[Add two or three from the pilot: statements the people found wrong, and how often.]]

## What it costs

Model calls for the scene builds cost about $0.02 a scene at list price in the runs stored so far, a plan about $0.07, a voice about a quarter of a cent, and a designed scene [[measured cost of Kimi designed scenes: tokens in the cost report, price to be added]]. Rendering an export is Lambda time, about a cent. The whole video, from brief to MP4, cost [[total from `cost-report.mjs` after the pilot, and Cost Explorer for the same days]]. These are estimates from stored token counts at the AWS list price; the AWS bill is the authority and I compare the two in [[date]]. All model calls ran on AWS credits.

## What the pilot showed

[[n]] developers made a video of their own repository. [[Median minutes to a finished video. How many videos they would show without changing them. How many statements they checked and how many were wrong. What stopped them most often, and what I changed after the first round.]] It is a small, friendly sample, and I say so.

## What I would do next

Delete an account from Settings, a list of past exports, music, and an honest comparison of more models for the scene builder.

## Try it

[[Link to https://snow.amplify.app, to the public repository, and to a published sample video.]]