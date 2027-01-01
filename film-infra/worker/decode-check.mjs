// Local check of the decoders against known answers. Usage: node film-infra/worker/decode-check.mjs
// 1. ReAmplify's tree: decode with a bitfield spec and compare with the reference film's own decoding (film.js treeCloud).
// 2. ReAmplify's logo SVG. 3. Bad specs must fail with a reason, not throw.
import { readFileSync } from 'node:fs';
import { runDecoder, normalize } from './decode.mjs';

const TREE = 'E:/personal projects/ReAmplify/apps/web/public/landing/tree-effect.js';
const OAK = 'E:/personal projects/ReaAmplify Video/reamplify-launch/src/oak.js';
const LOGO = 'E:/personal projects/ReAmplify/assets/brand/reamplify-logo-with-name.svg';
let failed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
  if (!ok) failed++;
};

// The spec a model would write from the file's comment "packed as 10 + 9 + 5 bits per point".
const spec = { decoder: 'base64-bitfields', file: 'apps/web/public/landing/tree-effect.js', variable: 'oakPoints', bytesPerRecord: 3, fields: [{ name: 'x', bits: 10 }, { name: 'y', bits: 9, flip: true }, { name: 'value', bits: 5, scale: 1 / 31 }] };
const tree = runDecoder(spec, readFileSync(TREE, 'utf8'));
check('tree decodes', tree.ok, tree.ok ? `${tree.count} points, grid fill ${tree.gridFill}` : tree.error);

// Reference: film.js treeCloud() reads the same bytes (from oak.js) with its own offsets and scales.
const oak = /atob\('([^']+)'\)/.exec(readFileSync(OAK, 'utf8'))[1];
const s = Buffer.from(oak, 'base64');
const ref = [];
for (let i = 0; i < s.length; i += 3) {
  const n = s[i] * 65536 + s[i + 1] * 256 + s[i + 2];
  const x = ((n >> 14) - 296) * 0.785;
  const y = 32 + (((n >> 5) & 511) - 45) * 0.815;
  ref.push([x / 262, -(y - 220) / 262, 0, (n & 31) / 31]);
}
check('same count as the reference', tree.ok && tree.count === ref.length, `${tree.count} vs ${ref.length}`);
if (tree.ok) {
  // Compare shapes after the same normalisation. The reference scales x by 0.785 and y by 0.815, the spec by 1 and 1,
  // so the shapes match up to a 3.7% stretch of one axis: compare x and y separately against their own ranges.
  const a = normalize(tree.points.map((p) => [p[0], p[1], 0, p[3]]), 3);
  const b = normalize(ref, 3);
  const spanA = [0, 1].map((d) => Math.max(...a.map((p) => p[d])) - Math.min(...a.map((p) => p[d])));
  const spanB = [0, 1].map((d) => Math.max(...b.map((p) => p[d])) - Math.min(...b.map((p) => p[d])));
  let worst = 0;
  for (let i = 0; i < a.length; i++) {
    for (const d of [0, 1]) {
      const ea = (a[i][d] - Math.min(...[a[0][d]])) / spanA[d];
      const eb = (b[i][d] - Math.min(...[b[0][d]])) / spanB[d];
      worst = Math.max(worst, Math.abs(ea - eb));
    }
  }
  check('same shape as the reference (per-axis, order kept)', worst < 1e-9, `worst difference ${worst.toExponential(2)}`);
  let valueDiff = 0;
  for (let i = 0; i < ref.length; i++) valueDiff = Math.max(valueDiff, Math.abs(tree.points[i][3] - ref[i][3]));
  check('same brightness values', valueDiff < 1e-9, `worst ${valueDiff}`);
}

const logo = runDecoder({ decoder: 'svg-path', file: 'assets/brand/reamplify-logo-with-name.svg' }, readFileSync(LOGO, 'utf8'));
check('logo svg decodes', logo.ok, logo.ok ? `${logo.pathCount} paths, ${logo.chars} chars, viewBox ${logo.viewBox}` : logo.error);

const text = readFileSync(TREE, 'utf8');
const bad = [
  ['wrong variable', { ...spec, variable: 'nope' }],
  ['too many bits', { ...spec, fields: [{ name: 'x', bits: 20 }, { name: 'y', bits: 20 }] }],
  ['wrong record size (noise)', { ...spec, bytesPerRecord: 2, fields: [{ name: 'x', bits: 8 }, { name: 'y', bits: 8 }] }],
  ['wrong field widths (noise)', { ...spec, fields: [{ name: 'x', bits: 12 }, { name: 'y', bits: 12 }] }],
  ['unknown decoder', { ...spec, decoder: 'eval' }],
  ['code in a field name', { ...spec, fields: [{ name: 'x;alert(1)', bits: 10 }, { name: 'y', bits: 9 }] }],
];
for (const [name, b] of bad) {
  const r = runDecoder(b, text);
  check(`bad spec refused: ${name}`, !r.ok, r.ok ? 'was accepted' : r.error);
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
