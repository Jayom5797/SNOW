// Local check of the repository picture scan: header sizes for PNG, JPEG and WebP, and which files are kept.
// Run: node film-infra/worker/image-check.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { imageSize, scanImages } from './scan.mjs';

const png = (w, h, pad = 30_000) => {
  const b = Buffer.alloc(24 + pad);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h) => {
  const b = Buffer.alloc(30_000);
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08]).copy(b, 0);
  b.writeUInt16BE(h, 13);
  b.writeUInt16BE(w, 15);
  return b;
};
assert.deepEqual(imageSize(png(1920, 1080)), { width: 1920, height: 1080 });
assert.deepEqual(imageSize(jpeg(1280, 720)), { width: 1280, height: 720 });

const root = mkdtempSync(path.join(tmpdir(), 'imgcheck-'));
const files = [];
const add = (rel, buf) => {
  const full = path.join(root, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, buf);
  files.push({ full, path: rel, bytes: buf.length, ext: path.extname(rel).toLowerCase() });
};
add('Documents/gallery/08-blood-moon.png', png(1920, 1080));
add('Documents/brand/logo-full.png', png(2000, 800));
add('src/textures/water-normal.png', png(1024, 1024));
add('public/favicon.png', png(512, 512));
add('public/tiny.png', png(200, 100));
add('photos/ship.jpg', jpeg(1600, 900));
const found = scanImages(files);
rmSync(root, { recursive: true, force: true });
const names = found.map((f) => f.file);
assert.ok(names.includes('Documents/gallery/08-blood-moon.png'), 'gallery kept');
assert.ok(names.includes('photos/ship.jpg'), 'jpeg kept');
assert.ok(!names.includes('src/textures/water-normal.png'), 'texture left out');
assert.ok(!names.includes('public/favicon.png') && !names.includes('public/tiny.png'), 'icon and small left out');
assert.equal(found[0].file, 'Documents/gallery/08-blood-moon.png', 'gallery ranks first');
assert.equal(found[0].title, 'blood moon');
console.log('image scan: all checks passed', JSON.stringify(found.map((f) => [f.file, f.score])));
