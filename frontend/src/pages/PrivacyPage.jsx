import { Link } from "react-router-dom";
import { AccountNav } from "../components/account/AccountLayout.jsx";
import PageShell from "../components/PageShell.jsx";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import useSession from "../hooks/useSession.js";

// What SNOW stores and who sees it, in plain words. Every line here has to stay true: change it when the product changes.
const SECTIONS = [
  {
    id: "privacy-stored",
    title: "What is stored",
    body: [
      "Your account: your email address, your name and your sign-in details (a password is stored only as a hash).",
      "The public repositories you import: their text files and pictures, copied so the helper can read them, and what the analysis found (functions, classes, calls).",
      "What you make: tours and drafts, diagrams, recordings of your voice and camera, voices made by AI, pictures, transcripts, the plans the helper wrote, and the videos you export.",
      "What viewers leave: a note pinned to a moment of a published video, with the name the viewer typed (or none), and reactions, which are kept only as totals.",
      "Telling your story: your answers stay on your device. They are sent once to the AI model to write the script. Only the lines you approve, and the ending you sign, become part of the video.",
    ],
  },
  {
    id: "privacy-ai",
    title: "What the AI services see",
    body: [
      "To plan and build a video, the text and pictures of the repository you chose are sent to the AI models of Amazon Bedrock, and the words of a script are sent to Amazon Polly to make a voice. A recording you make is sent to Amazon Transcribe for its written transcript. Nothing is sent for a repository you did not import.",
      "A voice made by the tool is labelled as AI wherever the video is shown. The helper can be wrong: you read and change the plan before anything is published.",
    ],
  },
  {
    id: "privacy-viewers",
    title: "People who watch a video",
    body: [
      "A link to a published video needs no account. Opening it is counted without identifying anyone: the video's owner sees how many times it was opened, started and finished, how long people watched on average, and in which tenth of the video they stopped. No address, cookie or account is stored for this, and a browser that asks not to be tracked (Do Not Track or Global Privacy Control) is not counted.",
      "The start guide can count, anonymously and only if you turn it on in Settings, where people leave it. Nothing is counted otherwise.",
    ],
  },
  {
    id: "privacy-cookies",
    title: "Cookies",
    body: ["One cookie keeps you signed in. There are no advertising or tracking cookies."],
  },
  {
    id: "privacy-keep",
    title: "How long things are kept, and deleting them",
    body: [
      "Deleting a tour deletes its drafts, recordings, voices and pictures. The stored files are removed within three days. A published video keeps the files it plays until you delete the tour.",
      "A video you export is kept for 14 days so you can download it, then deleted.",
      "To delete your account and everything stored for it, open Settings and choose Delete my account. It cannot be undone.",
    ],
  },
  {
    id: "privacy-where",
    title: "Where it runs",
    body: ["SNOW runs on Amazon Web Services in the United States (us-east-1): AWS Amplify for the app, sign-in and database, S3 for files, Lambda for the work. Your data is not sold or shared with anyone else."],
  },
  {
    id: "privacy-contact",
    title: "Contact",
    body: ["Utsav Singh, utsavsingh3529@gmail.com. This is a hackathon project made by one person, and these words describe what it does today."],
  },
];

export default function PrivacyPage() {
  useDocumentTitle("Privacy");
  const session = useSession();
  return (
    <PageShell app={session.status === "signed-in"}>
      <main id="main" tabIndex={-1} className="acct">
        {session.status === "signed-in" ? <AccountNav /> : null}
        <div className="acct__main acct__main--help">
          <h1 className="acct__title">Privacy</h1>
          <p className="acct__intro">What SNOW stores, who sees it, and how to have it deleted.</p>
          {SECTIONS.map((section) => (
            <section key={section.id} className="help-group" aria-labelledby={section.id}>
              <h2 id={section.id}>{section.title}</h2>
              {section.body.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </section>
          ))}
          <p className="help-more">
            Questions about signing in are in <Link to="/help">Help</Link>.
          </p>
        </div>
      </main>
    </PageShell>
  );
}