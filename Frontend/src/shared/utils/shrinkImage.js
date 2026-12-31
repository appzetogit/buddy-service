const MAX_SIDE = 2048; // the server caps pictures at this size too (localUpload.service.js)
const SMALL_ENOUGH = 300 * 1024;

/**
 * Makes a picture small in the browser, so a banner uploads in a second or two instead of sending the full
 * camera/design file. Transparency is kept. Returns the original file whenever shrinking is not possible or not useful.
 */
export async function shrinkImage(file) {
  // GIFs can be animated and SVGs are not pixels: a canvas would break both.
  if (!file || file.size <= SMALL_ENOUGH || !/^image\/(png|jpe?g|webp)$/i.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
    // A browser that cannot write WebP hands back a PNG, usually bigger than the original.
    if (!blob || blob.size >= file.size) return file;
    const ext = blob.type === "image/webp" ? "webp" : "png";
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.${ext}`, { type: blob.type });
  } catch {
    return file;
  }
}
