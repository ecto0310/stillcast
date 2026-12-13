import type { Bytes, Image } from "../model.ts";

/**
 * TIFFの先頭IFDからEXIFのOrientationを取得します。
 * @param metadata jpeg-jsが返すEXIFデータ
 * @return 1から8の向き。不正または未指定の場合は1
 */
function readOrientation(metadata?: Uint8Array): number {
  if (!metadata?.length) return 1;
  const start = metadata[0] === 0 ? 1 : 0;
  const view = new DataView(metadata.buffer, metadata.byteOffset + start, metadata.length - start);
  if (view.byteLength < 8) return 1;
  const order = view.getUint16(0), little = order === 0x4949;
  if ((!little && order !== 0x4d4d) || view.getUint16(2, little) !== 42) return 1;
  const directory = view.getUint32(4, little);
  if (directory < 8 || directory + 2 > view.byteLength) return 1;
  const count = view.getUint16(directory, little);
  if (count > (view.byteLength - directory - 2) / 12) return 1;
  for (let n = 0; n < count; n++) {
    const at = directory + 2 + n * 12;
    if (view.getUint16(at, little) !== 0x112) continue;
    if (view.getUint16(at + 2, little) !== 3 || view.getUint32(at + 4, little) !== 1) return 1;
    const result = view.getUint16(at + 8, little);
    return result >= 1 && result <= 8 ? result : 1;
  }
  return 1;
}

/**
 * 縮小済みJPEGのRGBAへEXIFの回転と反転を適用します。
 * @param image 縮小済みの画像
 * @param metadata JPEGのEXIFデータ
 * @return 表示方向に合わせた画像
 */
export function applyOrientation(image: Image, metadata?: Bytes): Image {
  const orientation = readOrientation(metadata);
  if (orientation === 1) return image;
  const width = orientation >= 5 ? image.height : image.width, height = orientation >= 5 ? image.width : image.height;
  const data = new Uint8Array(image.data.length);
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    let dx = x, dy = y;
    if (orientation === 2) dx = image.width - 1 - x;
    if (orientation === 3) { dx = image.width - 1 - x; dy = image.height - 1 - y; }
    if (orientation === 4) dy = image.height - 1 - y;
    if (orientation === 5) { dx = y; dy = x; }
    if (orientation === 6) { dx = image.height - 1 - y; dy = x; }
    if (orientation === 7) { dx = image.height - 1 - y; dy = image.width - 1 - x; }
    if (orientation === 8) { dx = y; dy = image.width - 1 - x; }
    const at = (y * image.width + x) * 4;
    data.set(image.data.subarray(at, at + 4), (dy * width + dx) * 4);
  }
  return { width, height, data };
}
