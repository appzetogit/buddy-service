import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

process.env.UPLOAD_ROOT = mkdtempSync(path.join(os.tmpdir(), 'taxi-up-'));
const { uploadDataUrl } = await import('./fileUpload.js');
const onDisk = (url) => path.join(process.env.UPLOAD_ROOT, url.split('/uploads/')[1]);

const png = await sharp({ create: { width: 2000, height: 1000, channels: 4, background: '#f00' } }).png().toBuffer();
const icon = await uploadDataUrl({ dataUrl: `data:image/png;base64,${png.toString('base64')}`, folder: 'taxi/app-modules' });
assert.match(icon.secureUrl, /\/uploads\/taxi\/app-modules\/.+\.webp$/);
assert.equal((await sharp(onDisk(icon.secureUrl)).metadata()).width, 600);

const pdf = await uploadDataUrl({ dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4').toString('base64')}`, folder: 'driver-documents' });
assert.match(pdf.secureUrl, /\.pdf$/);
assert.ok(existsSync(onDisk(pdf.secureUrl)));

await assert.rejects(uploadDataUrl({ dataUrl: 'data:text/html;base64,PGI+' }), /valid image or PDF/);
console.log('fileUpload ok');
