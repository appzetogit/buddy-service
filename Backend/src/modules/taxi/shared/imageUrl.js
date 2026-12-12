/**
 * Cloudinary delivers a resized WebP of an upload when asked in the URL (the original stays).
 * Admin artwork was served as uploaded: 5-6 MB per app-module icon. Other URLs, and URLs that
 * already carry a transformation, are returned unchanged.
 */
export const optimizedImageUrl = (url, width = 1200) =>
  String(url || '').replace(
    /(res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/)/,
    `$1f_webp,q_auto,w_${width},c_limit/$2`,
  );

/** Artwork shown in the apps. Documents, QR codes and selfies keep the original. */
export const appArtworkWidth = (name = '') => {
  if (/app-modules/i.test(name)) return 600;
  return /user-app|banner|notification|landing/i.test(name) ? 1200 : 0;
};
