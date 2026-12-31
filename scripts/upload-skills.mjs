// Uploads the skill index and every guide to the app's bucket.
// Usage: BUCKET_NAME=... S3_PREFIX=snow-studio/ AWS_PROFILE=snow node scripts/upload-skills.mjs
import fs from 'node:fs';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

const bucket = process.env.BUCKET_NAME;
if (!bucket) throw new Error('Set BUCKET_NAME.');
const prefix = (process.env.S3_PREFIX || '').replace(/^\/+|\/+$/g, '');
const root = path.resolve(process.env.SNOW_ROOT_DIR || '..');
const s3 = new S3Client({ region: process.env.BUCKET_REGION || 'us-east-1' });

const sources = {
  style: path.join(root, 'Snow-Styles-Skilsl', 'Snow-Detailed'),
  production: path.join(root, 'Snow-Production-Skills-295', 'Snow-Production'),
};
const catalogs = { style: 'src/data/snow-styles.json', production: 'src/data/snow-production.json' };

const uploads = [['skills/skill-index.json', 'src/data/skill-index.json', 'application/json']];
for (const [type, dir] of Object.entries(sources)) {
  for (const entry of JSON.parse(fs.readFileSync(catalogs[type], 'utf8').replace(/^\uFEFF/, ''))) {
    const file = path.join(dir, entry.path);
    if (!fs.existsSync(file)) throw new Error(`Missing guide for ${entry.id}: ${file}`);
    uploads.push([`skills/guides/${type}/${entry.id}.md`, file, 'text/markdown; charset=utf-8']);
  }
}

for (let i = 0; i < uploads.length; i += 16) {
  await Promise.all(
    uploads.slice(i, i + 16).map(([key, file, contentType]) =>
      s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: prefix ? `${prefix}/${key}` : key,
          Body: fs.readFileSync(file),
          ContentType: contentType,
        })
      )
    )
  );
}
console.log(`Uploaded ${uploads.length} objects to s3://${bucket}/${prefix ? `${prefix}/` : ''}skills/`);
