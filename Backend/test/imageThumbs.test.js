import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { writeThumbs, removeThumbs } from '../src/utils/imageThumbs.js';

sharp.cache(false); // Windows keeps files that sharp has read locked otherwise
const photo = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: '#c84' } })
    .composite([{ input: Buffer.alloc(w * h * 3, 7), raw: { width: w, height: h, channels: 3 } }]).webp({ quality: 95 }).toBuffer();

test('big pictures get _t400/_t800 copies, small, non-webp and private ones do not', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-'));
    const big = await photo(1600, 1200);
    assert.equal(await writeThumbs(root, path.join('food', 'items', 'a.webp'), big), 2);
    const small400 = await sharp(path.join(root, '_t400', 'food', 'items', 'a.webp')).metadata();
    assert.equal(small400.width, 400);
    assert.equal((await sharp(path.join(root, '_t800', 'food', 'items', 'a.webp')).metadata()).width, 800);

    assert.equal(await writeThumbs(root, path.join('food', 'items', 'tiny.webp'), await photo(300, 300)), 0);
    assert.equal(await writeThumbs(root, path.join('food', 'items', 'a.png'), big), 0);
    assert.equal(await writeThumbs(root, path.join('driver_docs', 'id.webp'), big), 0);
    assert.equal(await writeThumbs(root, path.join('food', 'items', 'broken.webp'), Buffer.from('not an image')), 0); // never throws

    await removeThumbs(root, path.join('food', 'items', 'a.webp'));
    assert.ok(!fs.existsSync(path.join(root, '_t400', 'food', 'items', 'a.webp')));
    fs.rmSync(root, { recursive: true, force: true });
});
