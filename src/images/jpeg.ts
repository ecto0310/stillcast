import jpeg from "../../vendor/jpeg-js/decoder.cjs";
import { HttpError } from "../errors.ts";
import type { Bytes, Image } from "../model.ts";
import { INPUT_PIXELS, JPEG_MEMORY_MIB } from "../settings.ts";
import { fit } from "./geometry.ts";
import { applyOrientation } from "./exif.ts";

/**
 * JPEGをメモリ予算内で読み込み、RGBAの割り当て前に出力寸法を縮小します。
 * @param bytes JPEGのバイト列
 * @param size 出力する長辺の上限
 * @return 向きを反映した縮小済みRGBA画像
 */
export function decodeJpeg(bytes: Bytes, size: number): Image {
  try {
    jpeg.Decoder.resetMaxMemoryUsage(JPEG_MEMORY_MIB * 1024 * 1024);
    const decoder = new jpeg.Decoder();
    decoder.opts = { tolerantDecoding: false, maxResolutionInMP: INPUT_PIXELS / 1_000_000 };
    decoder.parse(bytes);
    const dimensions = fit(decoder.width, decoder.height, size);
    jpeg.Decoder.requestMemoryAllocation(dimensions.width * dimensions.height * 4);
    const image = { ...dimensions, data: new Uint8Array(dimensions.width * dimensions.height * 4) };
    decoder.copyToImageData(image, true);
    return applyOrientation(image, decoder.exifBuffer);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof Error && /maxResolution|maxMemory/.test(error.message)) throw new HttpError(413, "JPEG exceeds decoder limits");
    throw new HttpError(415, "Invalid JPEG");
  }
}
