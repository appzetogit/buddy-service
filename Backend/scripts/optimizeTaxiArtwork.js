/**
 * One-time, safe to run again: app-module images get the optimized Cloudinary URL and the vehicle
 * PNGs get a WebP copy. Original files are kept; old values are backed up first.
 *   node scripts/optimizeTaxiArtwork.js
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { optimizedImageUrl } from '../src/modules/taxi/shared/imageUrl.js';
import { uploadImageBuffer } from '../src/services/localUpload.service.js';

await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
const db = mongoose.connection.db;
const modules = await db.collection('taxiappmodules').find({}).toArray();
const vehicles = await db.collection('taxivehicles').find({}).toArray();

const dir = path.join(os.homedir(), 'backups');
mkdirSync(dir, { recursive: true });
const backup = path.join(dir, `taxi-artwork-${Date.now()}.json`);
writeFileSync(backup, mongoose.mongo.BSON.EJSON.stringify({ modules, vehicles }));
console.log('backup:', backup);

for (const doc of modules) {
  const set = {};
  for (const field of ['mobile_menu_icon', 'mobile_menu_cover_image']) {
    const next = optimizedImageUrl(doc[field], 600);
    if (next !== String(doc[field] || '') && (await fetch(next)).ok) set[field] = next;
  }
  if (Object.keys(set).length) await db.collection('taxiappmodules').updateOne({ _id: doc._id }, { $set: set });
  console.log('module', doc.name, Object.keys(set).join(',') || 'unchanged');
}

const root = process.env.UPLOAD_ROOT || '/var/www/uploads';
for (const doc of vehicles) {
  const match = /\/uploads\/(taxi\/vehicles\/[\w-]+\.png)$/.exec(doc.image || '');
  if (!match) continue;
  const url = await uploadImageBuffer(await readFile(path.join(root, match[1])), 'taxi/vehicles', { maxDimension: 600 });
  const set = {};
  for (const field of ['image', 'icon', 'map_icon']) if (doc[field] === doc.image) set[field] = url;
  await db.collection('taxivehicles').updateOne({ _id: doc._id }, { $set: set });
  console.log('vehicle', doc.name, url);
}
await mongoose.disconnect();
