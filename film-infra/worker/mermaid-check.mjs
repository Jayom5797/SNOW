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
console.log('mermaid parser: all checks passed', g.edges.length, 'edges');
