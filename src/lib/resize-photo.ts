import { PHOTO_JPEG_QUALITY, PHOTO_MAX_SIDE } from "@/lib/constants";

/** The browser can't read this image (e.g. HEIC outside Safari). */
export class PhotoDecodeError extends Error {
  constructor() {
    super("Could not read the image");
    this.name = "PhotoDecodeError";
  }
}

/**
 * Shrinks a photo to at most PHOTO_MAX_SIDE on its longest side and re-encodes it as JPEG.
 *
 * Drawing through a canvas also drops all metadata, including the EXIF GPS position phones
 * record. That matters: photos end up on public share links. Orientation is applied first, so
 * dropping the EXIF orientation tag doesn't turn portrait photos sideways.
 */
export async function resizePhoto(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new PhotoDecodeError();
  }

  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Canvas unavailable");
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the photo"))),
      "image/jpeg",
      PHOTO_JPEG_QUALITY,
    );
  });
}
