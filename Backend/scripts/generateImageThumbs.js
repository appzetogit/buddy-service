// One-off: make the small copies (_t400 / _t800) for pictures uploaded before thumbnails existed.
// New uploads get them automatically (src/utils/imageThumbs.js). Existing originals are never touched,
// only new files are written under <uploadRoot>/_t400 and <uploadRoot>/_t800. Safe to re-run: a picture
// whose copies already exist is skipped.
// Usage: node scripts/generateImageThumbs.js [--dry]
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import dotenv from 'dotenv';
import { THUMB_WIDTHS, isThumbCandidate, writeThumbs } from '../src/utils/imageThumbs.js';

dotenv.config();
const dry = process.argv.includes('--dry');
const root = process.env.UPLOAD_ROOT || '/var/www/uploads';
sharp.concurrency(1); // the site is live while this runs: one picture at a time

function* walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('_t')) continue; // our own copies
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* walk(full);
        else yield full;
    }
}

let seen = 0;
let done = 0;
let skipped = 0;
let originalBytes = 0;
let thumbBytes = 0;
for (const file of walk(root)) {
    const relative = path.relative(root, file);
    if (!isThumbCandidate(relative)) continue;
    seen += 1;
    if (THUMB_WIDTHS.every((w) => fs.existsSync(path.join(root, `_t${w}`, relative)))) { skipped += 1; continue; }
    if (dry) continue;
    const buffer = fs.readFileSync(file);
    if (await writeThumbs(root, relative, buffer)) {
        done += 1;
        originalBytes += buffer.length;
        const small = path.join(root, '_t400', relative);
        thumbBytes += fs.existsSync(small) ? fs.statSync(small).size : buffer.length;
    }
}
console.log(`${seen} pictures${dry ? ' (dry run)' : ''}: ${done} got copies, ${skipped} already had them`);
if (done) console.log(`_t400 copies are ${Math.round((1 - thumbBytes / originalBytes) * 100)}% smaller than the originals they replace`);
