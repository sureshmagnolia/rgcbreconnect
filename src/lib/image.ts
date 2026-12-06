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
