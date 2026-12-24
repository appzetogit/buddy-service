import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

// Smaller copies of uploaded .webp pictures: <uploadRoot>/_t400/<same path> and _t800/<same path>.
// nginx serves them when a page asks for  <image url>?w=400  (or 600/800) and falls back to the
// original file when a copy does not exist, so a missing thumbnail can never break a picture.
export const THUMB_WIDTHS = [400, 800];
const thumbDir = (width) => `_t${width}`;

// Private documents are never shown in lists, no copies needed.
const PRIVATE_FOLDER_RE = /(doc|bill|selfie|fssai|kyc|licen|aadhaar|proof|agreement|signature)/i;

export const isThumbCandidate = (relativePath) => /\.webp$/i.test(relativePath) && !PRIVATE_FOLDER_RE.test(relativePath);

/** Best effort: the original is already saved, so any failure here is ignored. Returns how many copies were written. */
export async function writeThumbs(uploadRoot, relativePath, buffer) {
    if (!isThumbCandidate(relativePath) || !buffer?.length) return 0;
    let written = 0;
    try {
        const { width } = await sharp(buffer).metadata();
        for (const target of THUMB_WIDTHS) {
            if (!width || width <= target * 1.1) continue; // already small: the original is the copy
            const out = await sharp(buffer).resize({ width: target, withoutEnlargement: true }).webp({ quality: 78, effort: 4 }).toBuffer();
            if (out.length >= buffer.length) continue; // no gain
            const absolutePath = path.join(uploadRoot, thumbDir(target), relativePath);
            await fs.promises.mkdir(path.dirname(absolutePath), { recursive: true });
            await fs.promises.writeFile(absolutePath, out);
            written += 1;
        }
    } catch {
        // shortcut: a failed thumbnail is silent, nginx serves the original; add a log line if thumbnails ever go missing.
    }
    return written;
}

export async function removeThumbs(uploadRoot, relativePath) {
    for (const target of THUMB_WIDTHS) {
        await fs.promises.unlink(path.join(uploadRoot, thumbDir(target), relativePath)).catch(() => {});
    }
}
