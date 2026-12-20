import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docpdf-'));
process.env.UPLOAD_ROOT = root;
const { uploadDocumentBuffer } = await import('../src/services/localUpload.service.js');
const { config } = await import('../src/config/env.js');
config.uploadRoot = root;

test('a PDF document is stored unchanged as .pdf', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%%EOF');
    const saved = await uploadDocumentBuffer(pdf, 'test/doc');
    assert.match(saved.secure_url, /\.pdf$/);
    assert.deepStrictEqual(fs.readFileSync(path.join(root, `${saved.public_id}.pdf`)), pdf);
});

test('a PDF over 10 MB is refused', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024)]);
    await assert.rejects(uploadDocumentBuffer(big, 'test/doc'), { statusCode: 400 });
});

test('an image document is still compressed, and junk is still refused', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpH9QAAAABJRU5ErkJggg==', 'base64');
    assert.match((await uploadDocumentBuffer(png, 'test/doc', { mimeType: 'image/png' })).secure_url, /\.(png|webp)$/);
    await assert.rejects(uploadDocumentBuffer(Buffer.from('hello'), 'test/doc'), { statusCode: 400 });
});
