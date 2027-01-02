// Local syntax check of the page script inside render.mjs (it only runs inside Chromium on the worker).
// Run: node film-infra/worker/page-check.mjs
import { readFileSync } from 'node:fs';
import { modelHead } from './models.mjs';

const src = readFileSync(new URL('./render.mjs', import.meta.url), 'utf8');
const start = src.indexOf('const PAGE = `');
const end = src.indexOf('</html>`;', start);
const body = src.slice(start + 'const PAGE = `'.length, end + '</html>'.length);
const html = new Function('ORIGIN', 'modelHead', `return \`${body}\`;`)('http://film.local', modelHead);
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
if (!scripts.length) throw new Error('no inline script found');
for (const s of scripts) new Function(s); // throws on a syntax error
// the module that defines SnowModels must be a module (import syntax), so it is checked by its shape
if (!/<script type="module">[\s\S]*window\.SnowModels = \{/.test(html)) throw new Error('the SnowModels module is missing');
console.log(`page script parses (${scripts.length} inline script, ${scripts[0].length} chars)`);
