// Local check of the mermaid parser: node -e is avoided because of shell quoting. Run: node film-infra/worker/mermaid-check.mjs
import assert from 'node:assert/strict';
import { labelOf, parseMermaid } from './scan.mjs';

assert.equal(labelOf('([💡 Innovator])'), '💡 Innovator');
assert.equal(labelOf('[("PostgreSQL<br/>rubrics, evidence")]'), 'PostgreSQL\nrubrics, evidence');
assert.equal(labelOf('[[Sub routine]]'), 'Sub routine');
assert.equal(labelOf('{"Decision?"}'), 'Decision?');
assert.equal(labelOf('[Hosting<br/>React web app]'), 'Hosting\nReact web app');

const g = parseMermaid(['flowchart LR', 'BU([Innovator]) & EV([Organiser]) --> HOST[Hosting]', 'A-->B', 'my-node --> C', 'C -.->|"job API"| D', 'X --> Y --> Z'].join('\n'));
const has = (f, t) => g.edges.some((e) => e.from === f && e.to === t);
assert.ok(has('BU', 'HOST') && has('EV', 'HOST'), 'ampersand edges');
assert.ok(has('A', 'B'), 'A-->B without spaces');
assert.ok(has('my-node', 'C'), 'dashed id');
assert.ok(has('C', 'D') && g.edges.find((e) => e.from === 'C').label === 'job API', 'edge label');
assert.ok(has('X', 'Y') && has('Y', 'Z') && !has('X', 'Z'), 'chain');

// text between the dashes is an edge label, not a box (this drew boxes named "yes", "no", "your", "ship", "sinks")
const t = parseMermaid(['flowchart TD', 'A{Lit by your lantern?} -- yes --> B[Revealed]', 'A -- no --> C[Guns cannot aim]', 'S[Ship] == your ship sinks ==> D[Davy Jones Locker]', 'E -. maybe .-> F'].join('\n'));
const ids = t.nodes.map((n) => n.id).sort().join(',');
assert.equal(ids, 'A,B,C,D,E,F,S', `no word boxes from edge text (got ${ids})`);
const lab = (f, to) => t.edges.find((e) => e.from === f && e.to === to)?.label;
assert.equal(lab('A', 'B'), 'yes');
assert.equal(lab('A', 'C'), 'no');
assert.equal(lab('S', 'D'), 'your ship sinks');
assert.equal(lab('E', 'F'), 'maybe');
console.log('mermaid parser: all checks passed', g.edges.length, 'edges');
