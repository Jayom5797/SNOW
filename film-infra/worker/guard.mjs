// Keeps the worker off private networks. An address is chosen by whoever starts the job, and the worker runs inside
// an AWS account: without this, a request to 169.254.x.x or to a name that resolves to 10.x would reach internal hosts.
// Every request the browser makes is checked, not only the first. Ported from ReAmplify's packages/probes/src/site/guard.ts.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const V4_BLOCKED = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24],
  [0xc0000200, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24], [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];
const v4 = (ip) => ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;

export function isPrivateAddress(ip) {
  if (isIP(ip) === 4) {
    const n = v4(ip);
    return V4_BLOCKED.some(([base, bits]) => n >>> (32 - bits) === base >>> (32 - bits));
  }
  if (isIP(ip) === 6) {
    const s = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPrivateAddress(mapped[1]);
    return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s) || s.startsWith('64:ff9b:') || s.startsWith('2001:db8');
  }
  return true;
}

export class BlockedAddressError extends Error {}

const cache = new Map();
/** True when the host resolves only to public addresses. Cached per host for the life of the process. */
export function hostIsPublic(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return Promise.resolve(false);
  if (isIP(h)) return Promise.resolve(!isPrivateAddress(h));
  let p = cache.get(h);
  if (!p) {
    p = lookup(h, { all: true }).then((r) => r.length > 0 && r.every((a) => !isPrivateAddress(a.address)), () => false);
    cache.set(h, p);
  }
  return p;
}

/** Parses and checks a web address: http or https, a public host, ordinary ports, no credentials in it. */
export async function checkPublicUrl(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    throw new BlockedAddressError('This is not a web address.');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new BlockedAddressError('Only http and https addresses are visited.');
  if (u.username || u.password) throw new BlockedAddressError('Addresses with a user name or password are not visited.');
  if (u.port && !['80', '443', '8080', '8443'].includes(u.port)) throw new BlockedAddressError(`Port ${u.port} is not visited.`);
  if (!(await hostIsPublic(u.hostname))) throw new BlockedAddressError('The address points to a private or local network, so it is not visited.');
  return u;
}
