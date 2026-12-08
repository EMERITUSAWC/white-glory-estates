import sharp, { type Metadata } from "sharp";

export const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
export const MAX_PHOTOS_PER_PROPERTY = 40;

/** Widths we publish. The original is never kept, so GPS and camera details in the file are not published. */
export const VARIANTS = [
  { name: "thumb", width: 480 },
  { name: "medium", width: 960 },
  { name: "large", width: 1920 },
] as const;
export type VariantName = (typeof VARIANTS)[number]["name"];

export class ImageProblem extends Error {}

export type ProcessedImage = {
  width: number;
  height: number;
  variants: { name: VariantName; body: Buffer; width: number; height: number }[];
};

/**
 * Checks that the bytes really are a JPEG, PNG or WebP picture (the file name and the browser's claim are not trusted),
 * turns it upright, strips all metadata and makes the three web sizes.
 */
export async function processPhoto(input: Buffer): Promise<ProcessedImage> {
  if (input.length === 0) throw new ImageProblem("That file is empty.");
  if (input.length > MAX_PHOTO_BYTES) throw new ImageProblem("That photo is larger than 12 MB. Please use a smaller file.");
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: 80_000_000 }).metadata();
  } catch {
    throw new ImageProblem("That file is not a picture we can read. Please use a JPEG, PNG or WebP photo.");
  }
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
    throw new ImageProblem("Only JPEG, PNG and WebP photos are accepted.");
  }
  // Orientation 5 to 8 means the stored width and height are swapped once the photo is turned upright.
  const turned = (meta.orientation ?? 1) >= 5;
  const w0 = (turned ? meta.height : meta.width) ?? 0;
  const h0 = (turned ? meta.width : meta.height) ?? 0;
  if (w0 < 600 || h0 < 400) throw new ImageProblem("That photo is too small. Please use one at least 600 by 400 pixels.");

  const variants: ProcessedImage["variants"] = [];
  for (const v of VARIANTS) {
    const { data, info } = await sharp(input, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: v.width, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    variants.push({ name: v.name, body: data, width: info.width, height: info.height });
  }
  const large = variants[variants.length - 1];
  return { width: large.width, height: large.height, variants };
}
