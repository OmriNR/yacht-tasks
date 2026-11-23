/**
 * Photos are shrunk in the browser before upload: phones take 4-12 MB pictures, and they're kept in the
 * database. A 1600px JPEG is ~250 KB and still looks sharp full-screen on a phone.
 */
const FULL = 1600;
const THUMB = 640;

async function encode(img: ImageBitmap, max: number, quality: number) {
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
  if (!blob) throw new Error('לא הצלחתי לעבד את התמונה');
  const b64 = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1]);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
  return { b64, w, h };
}

export async function prepareImage(file: File) {
  let img: ImageBitmap;
  try {
    // Respect the camera's rotation flag so portrait photos stay upright
    img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`לא ניתן לפתוח את "${file.name}" (פורמט לא נתמך)`);
  }
  try {
    const full = await encode(img, FULL, 0.82);
    const thumb = await encode(img, THUMB, 0.75);
    return { image: full.b64, thumb: thumb.b64, width: full.w, height: full.h };
  } finally {
    img.close();
  }
}
