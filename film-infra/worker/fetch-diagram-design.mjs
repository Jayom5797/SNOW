// Copies the diagram-design references (MIT, https://github.com/cathrynlavery/diagram-design) into ./diagram-design,
// pinned to one commit. Only Markdown is copied; nothing from it is run. Run: node film-infra/worker/fetch-diagram-design.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dst = path.join(here, 'diagram-design');
const REFS = ['style-guide', 'layout-budget', 'animation', 'import-mermaid', 'primitives-core', 'drawing-checklist', 'output-spec', 'semantic-patterns', 'type-architecture', 'type-flowchart', 'type-data-flow', 'type-sequence', 'type-state', 'type-layer-stack', 'type-swimlane', 'type-process', 'type-high-level', 'type-loop', 'type-tree', 'type-timeline', 'type-dependency', 'type-deployment', 'type-er'];

const ua = { 'user-agent': 'snow-film-build/1' };
const sha = (await (await fetch('https://api.github.com/repos/cathrynlavery/diagram-design/commits/main', { headers: ua, signal: AbortSignal.timeout(20_000) })).json()).sha;
if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error('could not read the commit');
mkdirSync(dst, { recursive: true });
const files = ['LICENSE', 'skills/diagram-design/SKILL.md', ...REFS.map((r) => `skills/diagram-design/references/${r}.md`)];
const got = [];
await Promise.all(
  files.map(async (f) => {
    const res = await fetch(`https://raw.githubusercontent.com/cathrynlavery/diagram-design/${sha}/${f}`, { headers: ua, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return console.log(`missing ${f} (${res.status})`);
    const text = await res.text();
    writeFileSync(path.join(dst, path.basename(f)), text);
    got.push(`${path.basename(f)} ${text.length}`);
  })
);
writeFileSync(path.join(dst, 'SOURCE.txt'), `https://github.com/cathrynlavery/diagram-design at commit ${sha} (MIT, see LICENSE).\nCopied references only; nothing here is run.\n`);
console.log(`commit ${sha}\n${got.sort().join('\n')}`);
