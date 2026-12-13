import type { Bytes, Image, WebpDecoder } from "../model.ts";
import { HttpError } from "../errors.ts";
import { INPUT_BYTES, OUTPUT_DEFAULT } from "../settings.ts";
import { checkSize, resize } from "./geometry.ts";
import { decodeJpeg } from "./jpeg.ts";
import { decodePng } from "./png.ts";
import { inspectWebp } from "./webp-header.ts";

/**
 * ファイル内容で画像形式を判定し、制限を検証したうえで出力寸法へ復元します。
 * @param bytes 取得した画像データ
 * @param size 出力する長辺の上限
 * @param webp WebP用のWasmデコーダー
 * @return 縮小済みのRGBA画像
 */
export async function decodeImage(bytes: Bytes, size = OUTPUT_DEFAULT, webp?: WebpDecoder): Promise<Image> {
  if (bytes.length > INPUT_BYTES) throw new HttpError(413, "Image exceeds 16 MiB");
  checkSize(size);
  try {
    if (bytes[0] === 255 && bytes[1] === 216) return decodeJpeg(bytes, size);
    if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)) return await decodePng(bytes, size);
    if (bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70) {
      const dimensions = inspectWebp(bytes);
      if (!webp) throw new HttpError(503, "WebP decoder is unavailable");
      const image = await webp(bytes);
      if (image.width !== dimensions.width || image.height !== dimensions.height || image.data.length !== image.width * image.height * 4) throw new HttpError(415, "Invalid WebP decoder output");
      return resize(image, size);
    }
    throw new HttpError(415, "Supported formats: PNG, JPEG and static WebP");
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(415, "Invalid image data");
  }
}
