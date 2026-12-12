/**
 * Taxi uploads are saved on this server, like Food / Quick Commerce uploads.
 */
// Cloudinary is no longer used; utils/cloudinaryUpload.js is kept in case it is wanted again.
// import { uploadDataUrlToCloudinary } from '../../../utils/cloudinaryUpload.js';
import { ApiError } from '../../../utils/ApiError.js';
import { uploadImageBufferDetailed, uploadFileBuffer } from '../../../services/localUpload.service.js';
import { env } from './env.js';
import { appArtworkWidth } from './imageUrl.js';

const safeSegment = (value, fallback = '') =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.\-]+|[.\-]+$/g, '')
    .slice(0, 80) || fallback;

const safeFolder = (value) =>
  String(value ?? '')
    .split('/')
    .map((segment) => safeSegment(segment))
    .filter(Boolean)
    .slice(0, 6)
    .join('/');

/** Keeps every taxi upload under one folder, whatever sub-folder the caller asked for. */
const resolveFolder = (folder) => {
  const root = safeFolder(env.uploads.folder) || 'taxi';
  const sub = safeFolder(folder);
  if (!sub || sub === root || sub.startsWith(`${root}/`)) return sub || root;
  return `${root}/${sub}`;
};

export const uploadDataUrl = async ({
  dataUrl,
  folder = env.uploads.folder,
  publicIdPrefix = 'taxi-image',
}) => {
  const match = /^data:(image\/[\w.+-]+|application\/pdf);base64,([\s\S]+)$/.exec(String(dataUrl || ''));
  if (!match) {
    throw new ApiError(400, 'A valid image or PDF is required');
  }
  const buffer = Buffer.from(match[2], 'base64');
  const target = resolveFolder(folder);

  if (match[1] === 'application/pdf') {
    const secureUrl = await uploadFileBuffer(buffer, target, { format: 'pdf' });
    return { secureUrl, publicId: '', format: 'pdf', bytes: buffer.length };
  }

  // Always re-encoded (WebP, transparency kept). App artwork is also sized for a phone screen.
  const width = appArtworkWidth(`${folder} ${publicIdPrefix}`);
  const saved = await uploadImageBufferDetailed(buffer, target, width ? { maxDimension: width } : {});
  return { secureUrl: saved.secure_url, publicId: saved.public_id, format: saved.format, bytes: saved.bytes };
};

/** Same uploader. */
export const uploadRawFile = uploadDataUrl;
