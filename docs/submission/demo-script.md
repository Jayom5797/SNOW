# Demo video script (under 3 minutes)

Target length 2:45. Record the screen at 1920 by 1080 on https://snow.amplify.app (production), with your own voice or one of the AI voices (label it as AI if you use one). Every number below was measured in real runs in December 2026; speed up the waiting parts, and say so on screen ("sped up") when you do.

Use a repository you can speak about. The NeuroSight run is the most complete one: https://github.com/Utsav-Singh-35/neuroSight.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00 to 0:15 | The title card "SNOW", then the dashboard | "A repository is hard to explain. SNOW reads a public GitHub repository and makes a narrated explainer video of it, and a person stays in charge of every step." |
| 0:15 to 0:35 | Paste the repository address, press import, the file list appears | "Paste the address. A worker on AWS Lambda reads the code and the pictures. Python in depth, eleven other languages by name." |
| 0:35 to 1:05 | `/create`: type the brief, the outline appears with the "Left out of the plan" note and the pictures it chose | "The helper reads the README, the code and looks at the pictures, then proposes an outline. It tells me what my brief asked for that the repository cannot show. I change what I want and confirm." |
| 1:05 to 1:35 | The build board fills in scene by scene (sped up), then open one scene: the diagram, the code scene | "Each scene is built on its own. The checks are code, not a prompt: a figure has to be in a file the helper read, a diagram box has to point at real lines. A scene that fails is sent back." |
| 1:35 to 1:55 | Press "Design this scene": the designed scene appears | "A model can lay a figure scene out as its own designed scene. It is written as code and runs in a sandbox with no network." |
| 1:55 to 2:15 | "Make 7 voices", then play the video with captions | "An AI voice reads each script, labelled as AI. Captions follow the spoken words." |
| 2:15 to 2:35 | In the studio, change one line, press Undo; then Publish; the link opens signed out | "Everything is editable: the timeline, the diagram, the words. Publishing makes an immutable version with a link that needs no account." |
| 2:35 to 2:45 | Export MP4, then the finished video; the closing line | "Export makes an MP4 on a Lambda. SNOW. From repository to video." |

## Numbers you may say (all measured, sample sizes small)

- The outline took 21 to 31 seconds. Eight scenes were built in 37 to 58 seconds.
- A designed scene took 24 to 76 seconds each. Seven voices took 46 to 54 seconds.
- Exporting an 80 second video took 4 to 8 minutes.
- Re-check them against `worker/scripts/cost-report.mjs` and the logs right before you say them.

## Things to say about the build

AWS Amplify Gen 3 (app, sign-in, PostgreSQL with row level security), Lambda (worker, scene checker in an isolated VPC, exporter), S3, Bedrock (Nova and Kimi), Polly, Transcribe, CDK for everything that is not Amplify.

## Before recording

- Make the repository public (it is private today) and check the page https://snow.amplify.app loads signed out.
- Delete old test videos from the account you record with.
- Close other programs: the browser capture and the render share the machine.