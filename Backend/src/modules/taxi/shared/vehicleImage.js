import { uploadImageBuffer } from '../../../services/localUpload.service.js';

const INLINE_IMAGE = /^data:image\/(?:png|jpe?g|webp|gif);base64,([\s\S]+)$/;
const FIELDS = ['image', 'icon', 'map_icon', 'mapIcon'];

/**
 * Photos sent as base64 are saved as files and replaced by their URL. Stored inline they made
 * 10 vehicles weigh 71 MB, which every vehicle list then had to download.
 */
export const inlineVehicleImagesToUrls = async (payload = {}) => {
  const out = { ...payload };
  const uploaded = new Map(); // the form sends one photo in several fields: upload it once
  for (const field of FIELDS) {
    const match = typeof out[field] === 'string' && INLINE_IMAGE.exec(out[field]);
    if (!match) continue;
    if (!uploaded.has(out[field])) {
      // No mimeType on purpose: a PNG then becomes WebP too (transparency kept), about 5x smaller.
      const buffer = Buffer.from(match[1], 'base64');
      uploaded.set(out[field], await uploadImageBuffer(buffer, 'taxi/vehicles', { maxDimension: 600 }));
    }
    out[field] = uploaded.get(out[field]);
  }
  return out;
};
