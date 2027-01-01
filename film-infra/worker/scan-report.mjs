// Local helper: scans folders and prints a short report. Used to check the scan on real repositories before a build.
// Usage: node film-infra/worker/scan-report.mjs <name>=<folder> [<name>=<folder> ...]
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scanRepo } from './scan.mjs';

for (const arg of process.argv.slice(2)) {
  const [name, folder] = arg.split(/=(.*)/s);
  const r = scanRepo(folder, () => {});
  writeFileSync(path.join(tmpdir(), `scan-${name}.json`), JSON.stringify(r));
  const g = r.codeGraph;
  console.log(`== ${name} | files ${r.stats.files} | pages ${r.routes.pages.length} | api ${r.routes.api.length} | graph ${g.nodeCount} nodes ${g.edgeCount} edges | points ${r.docs.points.length} | facts ${r.docs.facts.length} | candidates ${r.candidateCount} | mermaid ${r.mermaid.length}`);
  console.log(`  title: ${r.docs.title} | tagline: ${(r.docs.tagline ?? '').slice(0, 100)}`);
  const libs = g.nodes.filter((n) => n.kind === 'external').sort((a, b) => b.uses - a.uses).slice(0, 10).map((n) => `${n.id.slice(4)}x${n.uses}`);
  console.log(`  libraries: ${libs.join(', ')}`);
  console.log(`  local edges: ${g.edges.filter((e) => !e.to.startsWith('lib:')).slice(0, 8).map((e) => `${e.from} -${e.kind}-> ${e.to}`).join(' ; ')}`);
  console.log(`  pages: ${r.routes.pages.slice(0, 8).map((x) => x.route).join(' ')}`);
  console.log(`  folder groups: ${g.groups.slice(0, 10).map((x) => `${x.id}(${x.files})`).join(' ')}`);
  console.log(`  folder edges: ${g.groupEdges.filter((e) => !e.to.startsWith('lib:')).slice(0, 8).map((e) => `${e.from}->${e.to} x${e.count}`).join(' ; ')}`);
  console.log(`  points: ${r.docs.points.slice(0, 5).map((x) => `[${x.section ?? ''}] ${(x.text ?? (x.cells ?? []).join(' / ')).slice(0, 70)}`).join(' || ')}`);
  console.log(`  colors: ${r.brand.colors.slice(0, 6).map((c) => `${c.value}(${c.sources[0]?.label ?? ''})`).join(' ')}`);
}
