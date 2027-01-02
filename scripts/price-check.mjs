// One-off: reads on-demand prices in us-east-1 from the AWS Price List API (needs pricing:GetProducts, which the CLI user has).
// Prints Fargate per vCPU-hour and GB-hour (Linux, x86) and a few GPU instance hourly prices. Run: node scripts/price-check.mjs
import { spawnSync } from 'node:child_process';

const aws = (args) => {
  const r = spawnSync('aws', ['pricing', 'get-products', '--region', 'us-east-1', ...args, '--output', 'json'], { encoding: 'utf8', env: { ...process.env, AWS_PAGER: '' }, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(r.stderr.slice(0, 300));
  return JSON.parse(r.stdout).PriceList.map((p) => JSON.parse(p));
};
const onDemand = (p) => {
  const term = Object.values(p.terms?.OnDemand ?? {})[0];
  const dim = term ? Object.values(term.priceDimensions)[0] : null;
  return dim ? { usd: Number(dim.pricePerUnit.USD), unit: dim.unit, desc: dim.description } : null;
};

const f = (field, value) => ['Type=TERM_MATCH,Field=' + field + ',Value=' + value];
const fargate = aws(['--service-code', 'AmazonECS', '--filters', ...f('location', 'US East (N. Virginia)')]);
for (const p of fargate) {
  const u = p.product.attributes.usagetype ?? '';
  if (!/^USE1-Fargate-(vCPU-Hours:perCPU|GB-Hours)$/.test(u)) continue;
  const d = onDemand(p);
  console.log(`Fargate ${u.replace('USE1-Fargate-', '')}: $${d.usd} per ${d.unit}`);
}
for (const type of ['g4dn.xlarge', 'g4dn.2xlarge', 'g5.xlarge', 'g6.xlarge', 'c7i.xlarge']) {
  const list = aws(['--service-code', 'AmazonEC2', '--filters', ...f('instanceType', type), ...f('location', 'US East (N. Virginia)'), ...f('operatingSystem', 'Linux'), ...f('tenancy', 'Shared'), ...f('preInstalledSw', 'NA'), ...f('capacitystatus', 'Used')]);
  const d = list.map(onDemand).find(Boolean);
  const a = list[0]?.product.attributes ?? {};
  console.log(`${type}: $${d?.usd ?? '?'} per hour (${a.vcpu ?? '?'} vCPU, ${a.memory ?? '?'}, GPU ${a.gpu ?? '-'} ${a.gpuMemory ?? ''})`);
}
