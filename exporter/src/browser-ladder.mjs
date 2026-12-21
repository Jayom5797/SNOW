// Finds a way to start Chrome for Remotion on this machine, and says what it found.
//
// On Lambda, Remotion's own Chrome Headless Shell has timed out ("Timed out after 25000 ms while trying to connect to the browser")
// with nothing logged by Chrome, while the same image starts it fine in Docker. Docker cannot reproduce Lambda's sandbox, and every
// guess costs a deploy, so one invocation tries several setups in order, logs each result, and the render uses the first that opens.
// The list is data (`rungs`), and `open` is passed in, so the order and the logging are tested without a browser.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * @typedef {{name: string, chromiumOptions?: object, browserExecutable?: () => Promise<string|null>, chromeMode?: string}} Rung
 * @param {object} o
 * @param {Rung[]} o.rungs
 * @param {(options: object) => Promise<{close: (...a: any[]) => Promise<any>}>} o.open  starts a browser with Remotion's options
 * @param {(line: string) => void} [o.log]
 * @param {(rung: Rung, error: unknown) => Promise<void>} [o.onFirstFailure]  runs once, after the first rung fails
 * @returns {Promise<{rung: Rung, options: object, tried: {name: string, ok: boolean, ms: number, error?: string}[]}>}
 */
export async function pickBrowser({ rungs, open, log = () => {}, onFirstFailure }) {
  const tried = [];
  let failures = 0;
  for (const rung of rungs) {
    const started = Date.now();
    try {
      const browserExecutable = rung.browserExecutable ? await rung.browserExecutable() : null;
      const options = { browserExecutable, chromiumOptions: rung.chromiumOptions ?? {}, ...(rung.chromeMode ? { chromeMode: rung.chromeMode } : {}) };
      const browser = await open(options);
      await browser.close({ silent: true }).catch(() => {});
      tried.push({ name: rung.name, ok: true, ms: Date.now() - started });
      log(JSON.stringify({ message: "Browser started", rung: rung.name, ms: Date.now() - started, after: failures }));
      return { rung, options, tried };
    } catch (error) {
      failures++;
      const text = String(error?.message ?? error).slice(0, 400);
      tried.push({ name: rung.name, ok: false, ms: Date.now() - started, error: text });
      log(JSON.stringify({ message: "Browser did not start", rung: rung.name, ms: Date.now() - started, error: text }));
      if (failures === 1 && onFirstFailure) await onFirstFailure(rung, error).catch((e) => log(JSON.stringify({ message: "Browser diagnosis failed", error: String(e?.message ?? e) })));
    }
  }
  const error = new Error(`No browser setup started. Tried: ${tried.map((t) => t.name).join(", ")}.`);
  error.tried = tried;
  throw error;
}

/** Remotion's Chrome Headless Shell: the file the renderer would start. Null when it is not where the installer puts it. */
export function findHeadlessShell(root = process.cwd()) {
  const base = join(root, "node_modules", ".remotion");
  if (!existsSync(base)) return null;
  const stack = [base];
  while (stack.length) {
    const dir = stack.pop();
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === "chrome-headless-shell" && statSync(path).isFile()) return path;
      if (statSync(path).isDirectory()) stack.push(path);
    }
  }
  return null;
}

/**
 * Starts a browser by hand for a few seconds, with the flags that matter, and reports how it ended: the exit code, the signal that
 * killed it, and what it wrote. Chrome said nothing to Remotion, so this is the only way to learn why it never answered.
 */
export function startByHand(executable, { ms = 6000, args = [] } = {}) {
  return new Promise((resolve) => {
    const output = [];
    let child;
    try {
      child = spawn(executable, ["--headless=old", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--remote-debugging-port=0", "--user-data-dir=/tmp/diagnose-chrome", "about:blank", ...args], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    } catch (error) {
      return resolve({ spawned: false, error: String(error?.message ?? error) });
    }
    const take = (chunk) => output.push(String(chunk));
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    let ended = null;
    child.on("error", (error) => resolve({ spawned: false, error: String(error?.message ?? error) }));
    child.on("exit", (code, signal) => {
      ended = { code, signal };
    });
    setTimeout(() => {
      const stillRunning = ended === null;
      if (stillRunning) child.kill("SIGKILL");
      resolve({ spawned: true, stillRunning, ...(ended ?? {}), output: output.join("").slice(0, 1800) });
    }, ms);
  });
}

/** What the machine looks like to Chrome: the facts that differ between Lambda and Docker. */
export function machineFacts() {
  const read = (path) => {
    try {
      return existsSync(path) ? readdirSync(path).length : "missing";
    } catch (error) {
      return `unreadable (${error.code ?? error.message})`;
    }
  };
  return { uid: process.getuid?.(), home: process.env.HOME, tmpdirEntries: read("/tmp"), devShm: existsSync("/dev/shm") ? "present" : "missing", node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576), env: { AWS_EXECUTION_ENV: process.env.AWS_EXECUTION_ENV ?? null, LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH ?? null } };
}
