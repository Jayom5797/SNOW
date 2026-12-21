import { Link } from "react-router-dom";
import { AccountNav } from "../components/account/AccountLayout.jsx";
import PageShell from "../components/PageShell.jsx";
import { StartTourButton } from "../components/onboarding/StartTour.jsx";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import useSession from "../hooks/useSession.js";

const GROUPS = [
  {
    id: "help-signin",
    title: "Signing in",
    items: [
      {
        question: "The confirmation email didn't arrive.",
        answer: (
          <>
            <p>
              Look in your spam folder first. The email comes from a shared sending address, and some mail
              providers filter it.
            </p>
            <p>
              Then wait one minute and ask for a new link: the sign-in page offers "Send the link again" after a
              refused sign-in. The server sends at most one confirmation or reset email per address per minute.
            </p>
            <p>
              The sender also has a limit of 100 account emails a day across the whole site. If you still get
              nothing, try again the next day.
            </p>
          </>
        ),
      },
      {
        question: "The link says it is invalid or has expired.",
        answer: (
          <p>
            A link that was already used, or that is old, is rejected. Request a new one from the{" "}
            <Link to="/signin">sign-in page</Link> and open only the newest email.
          </p>
        ),
      },
      {
        question: "I forgot my password.",
        answer: (
          <p>
            Use <Link to="/forgot-password">Forgot your password</Link>. The page gives the same answer whether or
            not an account exists for the address, so nobody can use it to check who has an account.
          </p>
        ),
      },
      {
        question: "The page says sign-in isn't available.",
        answer: (
          <p>
            That copy of SNOW isn't connected to its account service, so it has no working sign-in. Nothing is
            wrong with your account.
          </p>
        ),
      },
    ],
  },
  {
    id: "help-account",
    title: "Your account",
    items: [
      {
        question: "How do I sign out of my other devices?",
        answer: (
          <p>
            Open <Link to="/settings">Settings</Link>, find "Signed-in devices", and choose "Sign out my other
            devices". The device you are using stays signed in.
          </p>
        ),
      },
      {
        question: "Can I change my email address or delete my account?",
        answer: <p>Not yet. Neither is built. You can change your display name and password in Settings.</p>,
      },
      {
        question: "Why is my dashboard empty?",
        answer: (
          <p>
            Repositories appear after you import one. Paste a public GitHub address into "Import a repository" on the
            dashboard. The <Link to={{ pathname: "/", hash: "#docs-status" }}>status list</Link> shows what works today.
          </p>
        ),
      },
      {
        question: "Why did my import fail?",
        answer: (
          <>
            <p>
              The message under the import form says why. The common reasons are a private or misspelled repository, a
              repository over the limits (5,000 text files and 100 MB of text in total, with files over 1 MB skipped), or GitHub limiting requests.
            </p>
            <p>SNOW imports public repositories only. After a rate limit, wait a few minutes and use "Try again".</p>
          </>
        ),
      },
    ],
  },
  {
    id: "help-tours",
    title: "Tours",
    items: [
      {
        question: "Do viewers need an account?",
        answer: (
          <p>
            No. The design lets anyone with the link open a public or unlisted tour. Only the person who records
            tours signs in. Tours can't be published yet.
          </p>
        ),
      },
      {
        question: "Are images in my repository imported?",
        answer: (
          <p>
            Yes, for PNG, JPG, GIF and WebP, up to 4 MB each and 300 per import. They appear in the file list as
            "Image" and open as pictures. Other binary files, and images over the limit, are skipped and listed with
            a reason. SVG files are treated as text, not drawn, because an SVG can contain scripts.
          </p>
        ),
      },
      {
        question: "Which languages does SNOW understand?",
        answer: (
          <p>
            Python in depth, eleven more languages by their definitions (JavaScript, TypeScript, Java, Go, Rust, C, C++, C#, Ruby, PHP and Scala), and any other text file at a basic level. The{" "}
            <Link to={{ pathname: "/", hash: "#docs-languages" }}>language section of the docs</Link> has the
            details.
          </p>
        ),
      },
    ],
  },
];

export default function HelpPage() {
  useDocumentTitle("Help");
  const session = useSession();

  return (
    <PageShell app={session.status === "signed-in"}>
      <main id="main" tabIndex={-1} className="acct">
        {session.status === "signed-in" ? <AccountNav /> : null}
        <div className="acct__main acct__main--help">
          <h1 className="acct__title">Help</h1>
          <p className="acct__intro">Answers to the questions about accounts and sign-in that come up first.</p>
          {session.status === "signed-in" ? (
            <p className="help-tour">
              Want to be shown around? <StartTourButton className="acct-textbutton" />
            </p>
          ) : null}

          {GROUPS.map((group) => (
            <section key={group.id} className="help-group" aria-labelledby={group.id}>
              <h2 id={group.id}>{group.title}</h2>
              {group.items.map((item) => (
                <details key={item.question} className="help-item">
                  <summary>{item.question}</summary>
                  <div className="help-item__answer">{item.answer}</div>
                </details>
              ))}
            </section>
          ))}

          <p className="help-more">
            How the product is meant to work is in the <Link to={{ pathname: "/", hash: "#docs" }}>docs</Link>.
          </p>
        </div>
      </main>
    </PageShell>
  );
}
