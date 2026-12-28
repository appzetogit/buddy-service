// Image URLs typed into the bulk-upload excel: the server downloads them and stores its own copy.
// Used by both Food and Quick Commerce bulk imports.
import dns from 'dns/promises';
import net from 'net';
import sharp from 'sharp';
import ExcelJS from 'exceljs';
import { ValidationError } from '../../../core/auth/errors.js';
import { uploadImageBufferDetailed, extractImagePublicIdFromUrl } from '../../../services/localUpload.service.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_BULK_ROWS = 5000;

// Restaurants/sellers type these URLs, so never let them reach the server's own network (SSRF).
const blocked = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]].forEach(([ip, bits]) => blocked.addSubnet(ip, bits, 'ipv4'));

export const isPublicAddress = (ip) => {
    if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
    // Only global unicast IPv6 (2000::/3); this also rejects ::1, ULA, link-local and IPv4-mapped forms.
    return net.isIPv6(ip) && /^[23]/.test(ip);
};

export const isImageUrl = (value) => /^https?:\/\//i.test(String(value || '').trim());

/** "url1, url2" -> ['url1','url2']; a comma inside a URL is kept. Plain filenames split on commas. */
export const splitImageList = (value) => {
    const text = String(value || '').trim();
    const parts = isImageUrl(text) ? text.split(/[,;\s]+(?=https?:\/\/)/i) : text.split(',');
    return parts.map((s) => s.trim().replace(/[,;]+$/, '')).filter(Boolean);
};

async function download(url, hops = 0) {
    const { protocol, hostname } = new URL(url);
    if (!/^https?:$/.test(protocol)) throw new ValidationError('Image URL must start with http or https');
    const addresses = await dns.lookup(hostname.replace(/^\[|\]$/g, ''), { all: true }).catch(() => []);
    // shortcut: DNS is resolved again by fetch (rebinding window), pin the address if this ever faces hostile users.
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) {
        throw new ValidationError(`Image URL is not reachable: ${url}`);
    }
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
    if (response.status >= 300 && response.status < 400 && hops < 3) {
        return download(new URL(response.headers.get('location'), url).href, hops + 1);
    }
    if (!response.ok) throw new ValidationError(`Image URL returned ${response.status}: ${url}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_IMAGE_BYTES) throw new ValidationError(`Image is larger than 8MB: ${url}`);
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function fetchImage(url) {
    try {
        const buffer = await download(url);
        await sharp(buffer).metadata(); // rejects HTML pages and other non-images
        return buffer;
    } catch (error) {
        if (error instanceof ValidationError) throw error;
        throw new ValidationError(`Not a usable image URL: ${url}`);
    }
}

/** Validation run: throws when the URL does not give an image; saves nothing. */
export async function checkImageUrl(value) {
    const url = String(value || '').trim();
    if (!extractImagePublicIdFromUrl(url)) await fetchImage(url);
}

/** External image URL -> { url, publicId } of our stored copy. Our own upload URLs are kept as they are. */
export async function saveImageFromUrl(value, folder) {
    const url = String(value || '').trim();
    const own = extractImagePublicIdFromUrl(url);
    if (own) return { url, publicId: own };
    const buffer = await fetchImage(url);
    const saved = await uploadImageBufferDetailed(buffer, folder);
    return { url: saved.secure_url, publicId: saved.public_id };
}

/** Excel tab names allow 31 characters and none of []:*?/\\ */
export const sheetName = (name, fallback) => String(name || '').replace(/[[\]:*?/\\']/g, ' ').trim().slice(0, 31) || fallback;

/** Remembers which restaurant / store a template was made for (hidden sheet). */
export function markTemplateOwner(workbook, id, name) {
    const sheet = workbook.addWorksheet('Owner', { state: 'veryHidden' });
    sheet.addRow([String(id), String(name || '')]);
}

/**
 * Rejects the whole file when it was downloaded for a different restaurant / store than the one being uploaded to.
 * `required`: the admin picks the target by hand, so a file with no owner mark is refused too.
 */
export async function assertTemplateOwner(buffer, targetId, { required = false } = {}) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.getWorksheet('Owner');
    const id = String(sheet?.getCell('A1').value || '');
    if (!id) {
        if (required) throw new ValidationError('This file is not a template of the selected account. Download the template again after selecting it.');
        return;
    }
    if (id !== String(targetId)) {
        throw new ValidationError(`This template was downloaded for "${sheet.getCell('B1').value || 'another account'}". Select that one, or download a new template for the selected one.`);
    }
}

/** In-cell dropdown for rows 2..MAX_BULK_ROWS+1; the options live on a hidden sheet. */
export function addDropdown(workbook, sheet, column, options, { allowOther = false } = {}) {
    if (!column || !options.length) return;
    const lists = workbook.getWorksheet('Lists') || workbook.addWorksheet('Lists', { state: 'veryHidden' });
    const listColumn = lists.actualColumnCount + 1;
    options.forEach((option, i) => { lists.getCell(i + 1, listColumn).value = option; });
    const letter = lists.getColumn(listColumn).letter;
    const formula = `Lists!$${letter}$1:$${letter}$${options.length}`;
    for (let r = 2; r <= MAX_BULK_ROWS + 1; r += 1) {
        sheet.getCell(r, column).dataValidation = {
            type: 'list', allowBlank: true, formulae: [formula],
            showErrorMessage: !allowOther, errorTitle: 'Invalid value', error: 'Please choose a value from the dropdown list.',
        };
    }
}

const editDistance = (a, b) => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i += 1) {
        const next = [i];
        for (let j = 1; j <= b.length; j += 1) {
            next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = next;
    }
    return prev[b.length];
};

const spellKey = (value) => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
const spellWords = (value) => String(value ?? '').toLowerCase().trim().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

const isSingleTypoOrSwap = (a, b) => {
    if (a === b) return true;
    const dist = editDistance(a, b);
    if (dist === 1) return true;
    // Allow a single adjacent character transposition (e.g. "indain" <-> "indian")
    if (dist === 2 && a.length === b.length) {
        for (let i = 0; i < a.length - 1; i += 1) {
            if (a[i] !== b[i]) {
                return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
            }
        }
    }
    return false;
};

/** True when two category names look like one word spelled two ways ("Chinesse" / "Chinese", "South Indain" / "South Indian"). */
export const looksSame = (a, b) => {
    const x = spellKey(a);
    const y = spellKey(b);
    if (!x || !y) return false;
    // Numbers are meaningful ("Combo 1" / "Combo 2").
    if (x.replace(/\D/g, '') !== y.replace(/\D/g, '')) return false;
    if (x === y) return true;
    const minLen = Math.min(x.length, y.length);
    if (minLen < 7) return false;
    const wa = spellWords(a);
    const wb = spellWords(b);
    if (wa.length !== wb.length) return false;
    let changedWords = 0;
    for (let i = 0; i < wa.length; i += 1) {
        if (wa[i] !== wb[i]) {
            changedWords += 1;
            if (changedWords > 1 || Math.min(wa[i].length, wb[i].length) < 5 || !isSingleTypoOrSwap(wa[i], wb[i])) {
                return false;
            }
        }
    }
    return isSingleTypoOrSwap(x, y);
};

/**
 * Spelling warning for a category that does not exist yet: first against existing names, then against
 * the other new names in the same file (the spelling used most wins; a tie flags both).
 */
export const spellingIssue = (name, existingNames, newInFile = []) => {
    const known = existingNames.find((other) => looksSame(name, other));
    if (known) return `Category "${name}" looks like a spelling mistake. Did you mean "${known}"?`;
    const same = (other) => spellKey(other) === spellKey(name);
    const mine = newInFile.filter(same).length;
    const rival = newInFile.find((other) => !same(other) && looksSame(name, other)
        && newInFile.filter((n) => spellKey(n) === spellKey(other)).length >= mine);
    return rival ? `Category is written as both "${name}" and "${rival}" in this file. Use one spelling.` : '';
};
