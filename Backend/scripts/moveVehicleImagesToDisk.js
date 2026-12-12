/**
 * One-time: moves base64 photos stored inside taxi vehicle documents to files.
 * Backs the documents up first. Safe to run again (URLs are left alone).
 *   node scripts/moveVehicleImagesToDisk.js
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { Vehicle } from '../src/modules/taxi/admin/models/Vehicle.js';
import { inlineVehicleImagesToUrls } from '../src/modules/taxi/shared/vehicleImage.js';

await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
const docs = await Vehicle.collection.find({}).toArray();

const dir = path.join(os.homedir(), 'backups');
mkdirSync(dir, { recursive: true });
const backup = path.join(dir, `taxivehicles-${Date.now()}.json`);
writeFileSync(backup, mongoose.mongo.BSON.EJSON.stringify(docs));
console.log('backup:', backup, docs.length, 'vehicles');

for (const doc of docs) {
  const next = await inlineVehicleImagesToUrls(doc);
  const set = {};
  for (const field of ['image', 'icon', 'map_icon']) if (next[field] !== doc[field]) set[field] = next[field];
  if (!Object.keys(set).length) continue;
  if (Object.values(set).some((url) => !/^https?:\/\//.test(url))) {
    throw new Error('UPLOAD_PUBLIC_HOST is not set: URLs would be relative, nothing changed for ' + doc.name);
  }
  await Vehicle.collection.updateOne({ _id: doc._id }, { $set: set });
  console.log('moved:', doc.name, Object.keys(set).join(','), set.image || set.map_icon || set.icon);
}
await mongoose.disconnect();
