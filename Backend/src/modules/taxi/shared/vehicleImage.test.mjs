import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

process.env.UPLOAD_ROOT = mkdtempSync(path.join(os.tmpdir(), 'veh-'));
const { inlineVehicleImagesToUrls } = await import('./vehicleImage.js');

const png = await sharp({ create: { width: 2000, height: 1000, channels: 4, background: '#f00' } }).png().toBuffer();
const data = `data:image/png;base64,${png.toString('base64')}`;
const out = await inlineVehicleImagesToUrls({ image: data, icon: data, map_icon: 'https://x/y.png', name: 'Car' });

assert.match(out.image, /\/uploads\/taxi\/vehicles\/.+\.webp$/);
assert.equal(out.icon, out.image);
assert.equal(out.map_icon, 'https://x/y.png');
assert.equal(out.name, 'Car');
const files = readdirSync(path.join(process.env.UPLOAD_ROOT, 'taxi/vehicles'));
assert.equal(files.length, 1);
assert.equal((await sharp(path.join(process.env.UPLOAD_ROOT, 'taxi/vehicles', files[0])).metadata()).width, 600);
console.log('vehicleImage ok');
