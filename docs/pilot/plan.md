# SNOW pilot plan

A small pilot with 3 to 5 developers, so the Builder Center article can report real use and not only tests. Nothing in this file is a result: the numbers go in `results.csv` after the sessions, and the article quotes that file.

## What the pilot has to answer

1. Can a developer who has never seen SNOW turn their own public repository into a video they would show someone, in one sitting?
2. Is what the video says true? Every wrong or invented statement counts, because that is the main risk of a helper that writes about code.
3. What does a video cost to make, in time and in AWS spend?
4. What stopped people, and what did a change fix?

## Who

3 to 5 developers, each with a public GitHub repository they wrote or know well (so they can tell a wrong statement from a right one). A mix is better than five friends of the same kind: at least one student, at least one person who has never made a video. Recruit by a direct message; the text is in `invitation.md`.

## Before a session

- A fresh account is made for the person (or they sign up), so the start guide is shown as a new person would see it.
- The person says yes to the consent in `consent.md`. They can stop at any point and ask for their account and data to be deleted.
- Screen sharing is optional. If it is off, the person thinks aloud over a call, or writes notes.

## The session (about 45 minutes)

| Step | What the person does | What is written down |
|---|---|---|
| 1 | Imports their repository | seconds until the import finished, any error |
| 2 | Writes a brief on `/create` and reads the outline | seconds to the outline, what they changed, what they said about "left out" |
| 3 | Builds the scenes and, if they want, designs and voices | seconds to a finished video, scenes that failed, scenes they rebuilt |
| 4 | Opens the video, fixes one thing in the studio | what they tried, where they hesitated |
| 5 | Publishes and sends the link to someone | whether they did, to whom, and the viewer counts after a week |

Do not help unless the person is stuck for two minutes. Write down what was said, with the time. When helped, write that down too: it counts as a stop.

## What is counted

- **From the product:** viewer counts of the published link (opened, started, finished, where viewers stopped), the cost report (`worker/scripts/cost-report.mjs`), jobs that failed.
- **From the person:** the five answers in `questions.md`, and the number of statements in the video that they found wrong (the person watches the whole video once and marks each statement as right, wrong, or unsure).
- **From the observer:** the stops: where the person stopped, asked for help, or went back.

## Second round

After the first sessions, fix the two stops that happened most often. Ask two of the people (or two new ones) to do the session again, and compare the stops and the number of wrong statements. Report both rounds with their sizes.

## How the numbers are reported

- Say how many people (n). With fewer than 10 people, give counts and quotes, not percentages.
- Report the wrong statements as a count out of the statements checked, and show some of them.
- Cost is measured, not estimated, where Cost Explorer has it; say which parts are estimates.
- Say plainly that this is a small, friendly sample.