import sharp from "sharp";
import {
  MAX_MEDIA_BYTES,
  MediaContentValidator,
  MediaType,
} from "../../ports/media/media-storage";

const MAX_PIXELS = 16_000_000;
const MAX_DECODED_BYTES = MAX_PIXELS * 4;

/** Strictly decode supported still images while bounding compressed and raw size. */
export class SharpMediaValidator implements MediaContentValidator {
  async validate(type: string, bytes: Buffer): Promise<MediaType> {
    if (
      !Buffer.isBuffer(bytes) ||
      bytes.length === 0 ||
      bytes.length > MAX_MEDIA_BYTES
    )
      throw new Error("Invalid media size");
    if (type !== "image/png" && type !== "image/jpeg")
      throw new Error("Unsupported or invalid media content");
    try {
      const image = sharp(bytes, {
        failOn: "warning",
        limitInputPixels: MAX_PIXELS,
        sequentialRead: true,
      });
      const metadata = await image.metadata();
      const expected = type === "image/png" ? "png" : "jpeg";
      if (
        metadata.format !== expected ||
        !metadata.width ||
        !metadata.height ||
        metadata.width * metadata.height > MAX_PIXELS ||
        !metadata.channels ||
        metadata.channels > 4 ||
        (metadata.pages ?? 1) !== 1
      )
        throw new Error("Invalid media");
      const decoded = await image.raw().toBuffer({ resolveWithObject: true });
      if (
        decoded.info.width !== metadata.width ||
        decoded.info.height !== metadata.height ||
        decoded.info.channels > 4 ||
        decoded.data.length > MAX_DECODED_BYTES ||
        decoded.data.length === 0
      )
        throw new Error("Invalid media");
      return type;
    } catch {
      throw new Error("Unsupported or invalid media content");
    }
  }
}
