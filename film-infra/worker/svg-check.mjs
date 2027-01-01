// Local check: the SVG cleaner removes everything that could run or reach outside the file.
// Usage: node film-infra/worker/svg-check.mjs
import { cleanSvg } from './decode.mjs';

const bad = '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><foreignObject><div>x</div></foreignObject>' +
  '<image href="https://evil.example/x.png"/><path d="M0 0L10 10" style="fill:url(https://evil.example/f)" onclick="x()"/>' +
  '<use href="#a"/><linearGradient id="g"/><path fill="url(#g)" d="M1 1"/></svg>';
const out = cleanSvg(bad);
const gone = !/script|alert|onload|onclick|evil|foreignObject/i.test(out);
const kept = out.includes('href="#a"') && out.includes('url(#g)') && out.includes('xmlns=');
console.log(out);
console.log(`${gone ? 'PASS' : 'FAIL'} nothing that runs or links outside is left`);
console.log(`${kept ? 'PASS' : 'FAIL'} links inside the file are kept`);
process.exit(gone && kept ? 0 : 1);
