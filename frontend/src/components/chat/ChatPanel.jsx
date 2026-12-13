import { useEffect, useMemo, useRef, useState } from "react";
import useAgentRun from "../../hooks/useAgentRun.js";
import { apiFetch } from "../../lib/api.js";
import { backend } from "../../lib/backend.js";
import { phaseOf, recentActivity } from "../../lib/agentProgress.js";
import { QUESTION_MAX, addAsScene, cleanQuestion, clearMessages, loadMessages, saveMessages, putOnScene } from "../../lib/chat.js";
import { proposalToDiagram } from "../../lib/proposal.js";
import { Beam, Bot } from "../fx/fx.jsx";
import DiagramPreview from "../tours/DiagramPreview.jsx";
import Orb from "../ui/Orb.jsx";

// One answer from the helper: while it looks in the code, then the diagram it drew with the script to say over it.
function Reply({ message, repositoryId, scene, content, edit, disabled, applied, onApplied }) {
  const run = useAgentRun(message.jobId);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const suggestion = run.suggestions.find((item) => item.target === "diagram") ?? null;
  const converted = useMemo(() => (suggestion ? proposalToDiagram(suggestion.proposal) : null), [suggestion?.id]);
  if (run.status === "loading") return <p className="chat__thinking" role="status">One moment...</p>;
  if (run.status === "missing" || run.status === "error") return <p className="chat__problem" role="alert">That answer can't be loaded. Ask again.</p>;
  const { job } = run;
  const active = ["queued", "running"].includes(job.status);
  const script = suggestion?.proposal?.script ?? "";

  async function put(kind) {
    setBusy(true);
    setProblem("");
    const made = await backend.from("diagrams").insert({ repository_id: run.run.repository_id, snapshot_id: run.run.snapshot_id, name: converted.name, content: converted.content }).select("id").single();
    if (made.error) {
      setBusy(false);
      return setProblem(/too_many_diagrams|at most/i.test(made.error.message) ? "A repository can have at most 200 diagrams. Delete one you don't use." : "The diagram couldn't be added. Check your connection and try again.");
    }
    const diagramId = made.data.id;
    const input = { diagramId, script };
    const probe = kind === "scene" ? putOnScene(content, scene.key, input) : addAsScene(content, { ...input, title: converted.name });
    if (!probe.ok) {
      await backend.from("diagrams").delete().eq("id", diagramId);
      setBusy(false);
      return setProblem(probe.message);
    }
    edit((current) => {
      const next = kind === "scene" ? putOnScene(current, scene.key, input) : addAsScene(current, { ...input, title: converted.name });
      return next.ok ? next.content : current;
    });
    await run.decide(suggestion.id, "accepted");
    setBusy(false);
    return onApplied(message.jobId, { kind, notesKept: Boolean(probe.notesKept) });
  }

  if (active) {
    const phase = phaseOf(run.steps);
    const last = recentActivity(run.steps, 1)[0];
    return (
      <div className="chat__working" role="status" aria-live="polite">
        <Orb state={phase.orb} size={20} label={phase.heading} decorative />
        <span>
          {phase.heading}
          {last ? `. ${last.text}` : ""}
        </span>
        <button type="button" className="studio-btn studio-btn--small" disabled={cancelling} onClick={async () => { setCancelling(true); await run.cancel(); setCancelling(false); }}>
          {cancelling ? "Stopping..." : "Stop"}
        </button>
      </div>
    );
  }
  if (job.status === "cancelled") return <p className="chat__thinking">You stopped this answer.</p>;
  if (job.status === "failed") return <p className="chat__problem" role="alert">I couldn't answer that. {job.error ?? ""}</p>;
  const said = run.run?.summary ? String(run.run.summary) : "";
  if (!suggestion || !converted?.ok) return <p className="chat__text">{said || "I couldn't find an answer to that in the code. Try asking about a specific part, like a function or a file's job."}</p>;
  const done = applied?.[message.jobId];
  return (
    <div className="chat__answer" data-testid="chat-answer">
      {said ? <p className="chat__text">{said}</p> : null}
      <div className="chat__diagram" role="img" aria-label={`${converted.name}: ${converted.content.nodes.map((node) => node.label).join(", ")}`}>
        <DiagramPreview diagram={converted.content} label={converted.name} quiet />
      </div>
      <p className="chat__meta">
        <strong>{converted.name}</strong>, {converted.content.nodes.length} boxes, each pointing at real lines.
      </p>
      {script ? (
        <blockquote className="chat__script" data-testid="chat-script">
          {script}
        </blockquote>
      ) : null}
      {done ? (
        <p className="chat__done" role="status" data-testid="chat-done">
          {done.kind === "scene" ? "On the scene now." : "Added as a new scene."} {done.notesKept ? "The scene already had notes, so they were kept. " : ""}
          Confirm the diagram, then record or make a voice.
        </p>
      ) : (
        <div className="chat__actions">
          <button type="button" className="studio-btn studio-btn--primary" disabled={disabled || busy || !scene} onClick={() => put("scene")} title={scene ? `Use it on ${scene.title || "this scene"}` : "Add a scene first"}>
            Use on this scene
          </button>
          <button type="button" className="studio-btn" disabled={disabled || busy} onClick={() => put("new")}>
            Add as a new scene
          </button>
        </div>
      )}
      {problem ? <p className="chat__problem" role="alert">{problem}</p> : null}
    </div>
  );
}

/**
 * Ask about the code, get one diagram and a script back. The answer is a proposal: nothing changes in the tour until a button is pressed,
 * and every box in the diagram points at real lines (the helper's work is checked against the code before it is shown).
 */
export default function ChatPanel({ tourId, repositoryId, scene, content, edit, disabled = false }) {
  const [messages, setMessages] = useState(() => loadMessages(window.localStorage, tourId));
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [applied, setApplied] = useState({});
  const [working, setWorking] = useState(false);
  const bottom = useRef(null);
  useEffect(() => {
    saveMessages(window.localStorage, tourId, messages);
    bottom.current?.scrollIntoView?.({ block: "end" });
  }, [messages, tourId]);
  // Whether a reply is still being made, from the messages' own job rows, so the box stays shut while one is.
  const lastJob = [...messages].reverse().find((item) => item.jobId)?.jobId ?? null;
  useEffect(() => {
    let stale = false;
    if (!lastJob) return setWorking(false);
    const look = async () => {
      const row = await backend.from("jobs").select("status").eq("id", lastJob).maybeSingle();
      if (!stale) setWorking(Boolean(row.data) && ["queued", "running"].includes(row.data.status));
    };
    look();
    const timer = setInterval(look, 2500);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [lastJob]);
  const question = cleanQuestion(text);
  const busy = sending || working;

  async function send(event) {
    event.preventDefault();
    if (!question || busy) return;
    setSending(true);
    setError("");
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "chat", repositoryId, goal: question } });
    setSending(false);
    if (!answer.ok) return setError(answer.data?.error ?? "The helper couldn't be started. Try again in a moment.");
    const stamp = Date.now().toString(36);
    setMessages((current) => [...current, { id: `u${stamp}`, role: "user", text: question }, { id: `b${stamp}`, role: "bot", jobId: answer.data.id }]);
    setText("");
    setWorking(true);
    return undefined;
  }

  return (
    <section className="chat" aria-label="Ask about the code" data-testid="chat">
      <header className="chat__head">
        <Bot mood={busy ? "working" : "idle"} kind="clover" size={44} label="The helper" />
        <div>
          <h2>Ask about the code</h2>
          <p className="acct-note">Ask how a part works. You get one diagram, with every box pointing at real lines, and a script to say over it.</p>
        </div>
      </header>
      <div className="chat__log" role="log" aria-live="polite" aria-label="Conversation">
        {messages.length === 0 ? (
          <p className="chat__empty">For example: how does an upload get cleaned? Or: what happens when a request reaches the API?</p>
        ) : (
          messages.map((message) =>
            message.role === "user" ? (
              <p key={message.id} className="chat__bubble chat__bubble--me" data-testid="chat-me">
                {message.text}
              </p>
            ) : (
              <div key={message.id} className="chat__bubble chat__bubble--bot" data-testid="chat-bot">
                <Reply message={message} repositoryId={repositoryId} scene={scene} content={content} edit={edit} disabled={disabled} applied={applied} onApplied={(jobId, how) => setApplied((current) => ({ ...current, [jobId]: how }))} />
              </div>
            ),
          )
        )}
        <div ref={bottom} />
      </div>
      <form className="chat__form" onSubmit={send}>
        <Beam active={typing || busy} strength={0.6}>
          <div className="chat__box">
            <label htmlFor="chat-input" className="visually-hidden">
              Your question about the code
            </label>
            <textarea id="chat-input" rows={2} maxLength={QUESTION_MAX} value={text} placeholder="Ask about the code" disabled={disabled} onChange={(event) => setText(event.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) send(event); }} />
            <div className="chat__row">
              <span className="acct-note">{text.length} of {QUESTION_MAX}</span>
              {messages.length > 0 ? (
                <button type="button" className="studio-btn studio-btn--small" onClick={() => { clearMessages(window.localStorage, tourId); setMessages([]); setApplied({}); }} disabled={busy}>
                  Clear
                </button>
              ) : null}
              <button type="submit" className="studio-btn studio-btn--primary" disabled={!question || busy || disabled || !repositoryId} aria-busy={busy}>
                {busy ? "Working..." : "Ask"}
              </button>
            </div>
          </div>
        </Beam>
        {error ? <p className="chat__problem" role="alert">{error}</p> : null}
      </form>
    </section>
  );
}