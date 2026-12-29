import { Link } from "react-router-dom";

const INDEX = [
  { id: "docs-tours", label: "What a tour is" },
  { id: "docs-languages", label: "Language support" },
  { id: "docs-agents", label: "The AI helper" },
  { id: "docs-status", label: "What works today" },
];

// Every statement here comes from .kiro/specs/snow-v1/requirements.md or
// from what is built on the branch. Keep the status lists in step with
// .kiro/steering/snow-state.md when features land.
export default function DocsSection() {
  return (
    <section id="docs" className="docs" aria-labelledby="docs-title">
      <div className="docs__inner">
        <aside className="docs__index">
          <h2 id="docs-title">Docs</h2>
          <p>How a SNOW tour is built, and which parts exist today.</p>
          <nav aria-label="Docs sections">
            <ol>
              {INDEX.map((entry) => (
                <li key={entry.id}>
                  <a href={`#${entry.id}`}>{entry.label}</a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <div className="docs__body">
          <article id="docs-tours">
            <h3>What a tour is</h3>
            <p>
              A tour is a list of scenes. You record each scene by talking through part of the code. A scene holds your
              narration, a transcript, a diagram you can edit, and code references. A code reference is a file path and
              a line range in one imported commit.
            </p>
            <p>
              Every tour is pinned to a commit, so a reference keeps pointing at the code you described even after the
              repository changes. Publishing creates a version that cannot be edited. Viewers open a public or unlisted
              tour without an account, and can open any referenced code in a read-only panel.
            </p>
          </article>

          <article id="docs-languages">
            <h3>Language support</h3>
            <p>Every imported file gets one of three levels, and the interface shows which.</p>
            <dl className="docs__levels">
              <div>
                <dt>Deep</dt>
                <dd>
                  Python. Functions, classes, methods and imports are extracted, imports are resolved to files in the
                  commit, and a call graph is built.
                </dd>
              </div>
              <div>
                <dt>Symbols</dt>
                <dd>
                  JavaScript, TypeScript, Java, Go, Rust, C, C++, C#, Ruby, PHP and Scala. Definitions come from
                  tree-sitter tag queries. A call is linked to a definition by name only, so each link is marked as lower
                  confidence, and a name that matches more than three definitions is left unlinked. Imports are not
                  followed at this level. A language is listed only after an automated test on a sample in that language
                  passes.
                </dd>
              </div>
              <div>
                <dt>Any file</dt>
                <dd>Every other text file. You can reference a file and a line range, and the code is highlighted.</dd>
              </div>
            </dl>
          </article>

          <article id="docs-agents">
            <h3>The AI helper</h3>
            <p>
              One helper, the Tour Builder, reads your imported repository and works in four ways. It proposes diagrams whose boxes
              cite exact lines of code. It plans a whole short video from a brief (Make a video). It writes an outline you can change
              and then builds each scene from what the files say (Create). And it answers a question about the code with a diagram and
              a script, in the studio's Chat. A figure on screen has to appear in a file it read, and a picture is chosen by looking at it.
            </p>
            <p>
              The helper gets read-only tools over the imported code plus tools to write drafts. It cannot publish, it runs within
              step, token and time limits, and every run is recorded. You accept, edit or reject each change. Two agents from the first
              plan were not built: one that checks a tour against newer commits, and one that reads viewer feedback.
            </p>
          </article>

          <article id="docs-status">
            <h3>What works today</h3>
            <div className="docs__status">
              <div>
                <h4>Built</h4>
                <ul>
                  <li>Sign-up with email confirmation, sign-in with email or GitHub, password reset</li>
                  <li>
                    Making a video from a repository: the helper plans it, an AI voice (Amazon Polly, always labelled as AI) or your own
                    voice reads it, and the result is a link and an MP4 file
                  </li>
                  <li>
                    Account pages: <Link to="/dashboard">dashboard</Link>, <Link to="/profile">profile</Link>,{" "}
                    <Link to="/settings">settings</Link> and <Link to="/help">help</Link>
                  </li>
                  <li>Database tables for repositories, snapshots, files, symbols and jobs, with per-user access rules</li>
                  <li>
                    Importing a public GitHub repository, with limits of 5,000 text files, 1 MB per file and 100 MB of text in total (binary files do not count)
                  </li>
                  <li>Tours: create one on an imported repository, add, rename, reorder and delete scenes, with changes saved as you type</li>
                  <li>
                    A <Link to="/diagrams">diagram library</Link>: draw a diagram once, point its nodes at exact lines of code, and reuse it in
                    as many scenes as you like, or copy it for one scene
                  </li>
                  <li>
                    Recording a scene in the browser, with your microphone or with your microphone and camera. You choose where your face appears
                    (shape, corner or beside the diagram, and size), and can change it after recording
                  </li>
                  <li>A written transcript for each recording, in English, that you can correct line by line</li>
                  <li>Highlights: while the narration plays, the part of the diagram you are talking about stands out</li>
                  <li>
                    Pointing: while you record, your mouse pointer, your clicks and anything you draw with the pen on the diagram are recorded and
                    replayed in step with your voice. Viewers can hide them
                  </li>
                  <li>
                    A timeline for the whole tour: scenes as clips as wide as their recordings. Drag a clip to reorder it, drag its edges to trim
                    the start or end, or split a scene at the playhead. Trimming never changes the recording, so you can undo it
                  </li>
                  <li>Undo and redo (Ctrl+Z and Ctrl+Shift+Z) in the tour, scene and diagram editors</li>
                  <li>
                    Tools that read your narration: suggested highlights (when you say a node's name, the diagram points at it), skipping long
                    silences and filler words like "um" without changing the recording, and captions that mark the word being spoken
                  </li>
                  <li>
                    The Tour Builder: an AI helper that reads an imported repository, shows every step it took, and proposes diagrams whose
                    nodes cite exact lines of code. It can only read and propose. A diagram is added to your library only when you accept it
                  </li>
                  <li>
                    The tour player: narration, captions, the line being spoken, highlights, a scene list, speed control and keyboard shortcuts
                  </li>
                  <li>
                    A code panel: click a node while the narration plays and the real code it points at opens beside the player, in a floating
                    window, or full screen, with the referenced lines marked
                  </li>
                  <li>
                    Publishing: checks tell you what is broken or unfinished, then you publish a version that cannot be edited and share a link.
                    Viewers watch without an account. You can publish again, or stop sharing and the link stops working at once
                  </li>
                  <li>A file browser and a read-only, syntax-colored code view for imported repositories</li>
                  <li>Images from the repository (PNG, JPG, GIF and WebP, up to 4 MB each) are kept and shown as pictures</li>
                  <li>Python analysis: functions, classes, methods, imports and the calls between them</li>
                  <li>Definitions and name-matched call links for JavaScript, TypeScript, Java, Go, Rust, C, C++, C#, Ruby, PHP and Scala</li>
                </ul>
              </div>
              <div>
                <h4>Not built yet</h4>
                <ul>
                  <li>Import links and exact call links for languages other than Python</li>
                  <li>A public list of tours to browse. A tour set to Public works like an unlisted one for now</li>
                  <li>An agent that checks a tour against newer commits, and one that suggests changes from viewer feedback</li>
                  <li>Viewer confusion markers and questions (viewers can leave a note at a moment instead)</li>
                </ul>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
