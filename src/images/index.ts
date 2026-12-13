import type { Bytes, Image } from "../model.ts";
import { HttpError } from "../errors.ts";
import { INPUT_BYTES, OUTPUT_DEFAULT } from "../settings.ts";
import { checkSize } from "./geometry.ts";
import { decodeJpeg } from "./jpeg.ts";
import { decodePng } from "./png.ts";

/**
 * ファイル内容で画像形式を判定し、制限を検証したうえで出力寸法へ復元します。
 * @param bytes 取得した画像データ
 * @param size 出力する長辺の上限
 * @return 縮小済みのRGBA画像
 */
export async function decodeImage(bytes: Bytes, size = OUTPUT_DEFAULT): Promise<Image> {
  if (bytes.length > INPUT_BYTES) throw new HttpError(413, "Image exceeds 16 MiB");
  checkSize(size);
  try {
    if (bytes[0] === 255 && bytes[1] === 216) return decodeJpeg(bytes, size);
    if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)) return await decodePng(bytes, size);
    throw new HttpError(415, "Supported formats: PNG and JPEG");
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(415, "Invalid image data");
  }
}
