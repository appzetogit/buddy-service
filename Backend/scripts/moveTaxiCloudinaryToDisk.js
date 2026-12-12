/**
 * One-time, safe to run again: downloads every Cloudinary file referenced by taxi collections to
 * this server and points the documents at it. Changed documents are backed up first; nothing is
 * deleted on Cloudinary. App artwork is resized, documents are stored byte for byte.
 *   node scripts/moveTaxiCloudinaryToDisk.js
 */
import 'dotenv/config';
import { appendFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { appArtworkWidth } from '../src/modules/taxi/shared/imageUrl.js';
import { uploadFileBuffer, uploadImageBuffer } from '../src/services/localUpload.service.js';

const CLOUDINARY = /^https?:\/\/res\.cloudinary\.com\/[^\s"]+$/;
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };
const moved = new Map();
let failed = 0;

const move = async (url) => {
  if (moved.has(url)) return moved.get(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  const type = String(response.headers.get('content-type') || '').split(';')[0];
  if (!EXTENSIONS[type]) throw new Error(`unexpected type ${type}`);
  const folder = decodeURIComponent(/\/v\d+\/(.*)\/[^/]+$/.exec(url)?.[1] || 'taxi/migrated');
  const width = appArtworkWidth(url);
  const next = width && type !== 'application/pdf'
    ? await uploadImageBuffer(buffer, folder, { maxDimension: width })
    : await uploadFileBuffer(buffer, folder, { format: EXTENSIONS[type] });
  if (!/^https?:\/\//.test(next)) throw new Error('UPLOAD_PUBLIC_HOST is not set');
  moved.set(url, next);
  return next;
};

const findUrls = (value, key, found) => {
  if (typeof value === 'string') {
    if (CLOUDINARY.test(value)) found.push([key, value]);
  } else if (Array.isArray(value) || value?.constructor === Object) {
    for (const [k, v] of Object.entries(value)) findUrls(v, key ? `${key}.${k}` : k, found);
  }
};

await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
const db = mongoose.connection.db;
const dir = path.join(os.homedir(), 'backups');
mkdirSync(dir, { recursive: true });
const backup = path.join(dir, `taxi-cloudinary-${Date.now()}.jsonl`);
let documents = 0;

for (const { name } of await db.listCollections().toArray()) {
  if (!/^taxi/i.test(name)) continue;
  for await (const doc of db.collection(name).find({})) {
    const found = [];
    findUrls(doc, '', found);
    if (!found.length) continue;
    const set = {};
    for (const [key, url] of found) {
      try {
        set[key] = await move(url);
      } catch (error) {
        failed += 1;
        console.log('FAILED', name, key, error.message, url);
      }
    }
    if (!Object.keys(set).length) continue;
    appendFileSync(backup, `${mongoose.mongo.BSON.EJSON.stringify({ collection: name, doc })}\n`);
    await db.collection(name).updateOne({ _id: doc._id }, { $set: set });
    documents += 1;
    console.log(name, Object.keys(set).length, 'files');
  }
}
console.log('done:', moved.size, 'files,', documents, 'documents,', failed, 'failed, backup', documents ? backup : '(none)');
await mongoose.disconnect();
