/**
 * Shrinks a photo in the browser to a centred square thumbnail and returns a data URL.
 * 192px WebP (JPEG where WebP encoding isn't supported) is typically 5–15 KB,
 * small enough to store inline in the database under row-level security.
 */
export const AVATAR_PX = 192;
export const AVATAR_MAX_CHARS = 38_000; // DB check allows 40,000

export async function compressAvatar(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This image format isn't supported here. Please use a JPG or PNG.");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_PX;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, AVATAR_PX, AVATAR_PX);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  bitmap.close();

  for (let q = 0.72; q >= 0.3; q -= 0.1) {
    let url = canvas.toDataURL("image/webp", q);
    if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= AVATAR_MAX_CHARS) return url;
  }
  throw new Error("Could not make the image small enough. Try a different photo.");
}

export function isSmallImage(s: string | null): boolean {
  return s === null || (s.length <= 40_000 && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(s));
}

async function draw(file: File, maxPx: number) {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("This image format isn't supported here. Please use a JPG or PNG."); }
  const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, q: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not process image"))), "image/webp", q));
}

/**
 * Prepares a post photo: a full-size version (longest side 1600px, usually 150–600 KB) for
 * Drive, plus a small inline thumbnail (≤ 40 KB) so the feed loads instantly.
 * GIFs are uploaded as-is to keep animation.
 */
export async function preparePhoto(file: File): Promise<{ full: Blob; name: string; thumb: string; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  const big = await draw(file, 1600);
  let full: Blob = file;
  if (file.type !== "image/gif") {
    full = await toBlob(big, 0.82);
    if (full.type !== "image/webp") full = await new Promise((r, j) => big.toBlob((b) => (b ? r(b) : j(new Error("Could not process image"))), "image/jpeg", 0.82));
    if (full.size > 3.8 * 1024 * 1024) full = await toBlob(big, 0.6);
  }
  if (full.size > 4 * 1024 * 1024) throw new Error("That image is too large even after compression (max 4 MB).");
  const small = await draw(file, 480);
  let thumb = "";
  for (let q = 0.7; q >= 0.3; q -= 0.1) {
    thumb = small.toDataURL("image/webp", q);
    if (!thumb.startsWith("data:image/webp")) thumb = small.toDataURL("image/jpeg", q);
    if (thumb.length <= AVATAR_MAX_CHARS) break;
  }
  const ext = full.type === "image/gif" ? "gif" : full.type === "image/jpeg" ? "jpg" : "webp";
  return { full, name: file.name.replace(/\.[^.]+$/, "") + "." + ext, thumb, width: big.width, height: big.height };
}
