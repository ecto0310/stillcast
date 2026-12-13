import { HttpError } from "../errors.ts";
import type { Bytes, Image } from "../model.ts";
import { RowReader } from "../streams.ts";
import { checkPixels, fit, position } from "./geometry.ts";

interface Png { width: number; height: number; depth: number; color: number; channels: number; dataStart: number; dataEnd: number; palette?: Bytes; alpha?: Bytes }
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

/**
 * PNGチャンクの種類とデータに対するCRC32を求めます。
 * @param bytes チェックサムの対象
 * @return 符号なしCRC32
 */
function checksum(bytes: Bytes): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * PNGのチャンクと画素数を検証し、連続する圧縮データの範囲を記録します。
 * @param bytes PNG全体のバイト列
 * @return 展開に必要なメタデータ
 */
function inspect(bytes: Bytes): Png {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let png: Png | undefined, dataSeen = false, ended = false;
  for (let at = 8; at < bytes.length;) {
    if (at + 12 > bytes.length) throw new HttpError(415, "Truncated PNG chunk");
    const length = view.getUint32(at), end = at + 12 + length;
    if (end > bytes.length) throw new HttpError(415, "Truncated PNG chunk");
    const kind = new TextDecoder().decode(bytes.subarray(at + 4, at + 8)), data = bytes.subarray(at + 8, end - 4);
    if (checksum(bytes.subarray(at + 4, end - 4)) !== view.getUint32(end - 4)) throw new HttpError(415, "Invalid PNG checksum");
    if (kind === "IHDR") {
      if (at !== 8 || length !== 13 || png) throw new HttpError(415, "Invalid PNG header");
      const width = view.getUint32(at + 8), height = view.getUint32(at + 12), depth = data[8], color = data[9];
      checkPixels(width, height);
      const channels = new Map([[0, 1], [2, 3], [3, 1], [4, 2], [6, 4]]).get(color);
      if (!channels || !(depth === 8 || ([0, 3].includes(color) && [1, 2, 4].includes(depth))) || data[10] || data[11] || data[12]) {
        throw new HttpError(415, "Supported PNG: non-interlaced, 1/2/4/8-bit grayscale or palette, 8-bit RGB/RGBA");
      }
      png = { width, height, depth, color, channels, dataStart: 0, dataEnd: 0 };
    } else {
      if (!png) throw new HttpError(415, "Missing PNG header");
      if (kind === "PLTE") {
        if (dataSeen || !length || length % 3 || length > 768 || png.palette) throw new HttpError(415, "Invalid PNG palette");
        png.palette = data;
      } else if (kind === "tRNS") {
        if (dataSeen || png.alpha || !([0, 2, 3].includes(png.color)) ||
            (png.color === 0 && length !== 2) || (png.color === 2 && length !== 6) ||
            (png.color === 3 && (!png.palette || length > png.palette.length / 3))) throw new HttpError(415, "Invalid PNG transparency");
        png.alpha = data;
      } else if (kind === "IDAT") {
        if (dataSeen && png.dataEnd !== at) throw new HttpError(415, "PNG image data chunks must be consecutive");
        if (!dataSeen) png.dataStart = at;
        dataSeen = true; png.dataEnd = end;
      } else if (kind === "IEND") {
        if (length || end !== bytes.length) throw new HttpError(415, "Invalid PNG end");
        ended = true; break;
      } else if (!(bytes[at + 4] & 32)) throw new HttpError(415, "Unsupported PNG critical chunk");
    }
    at = end;
  }
  if (!png || !ended || !dataSeen || (png.color === 3 && !png.palette)) throw new HttpError(415, "Incomplete PNG");
  return png;
}

/**
 * PNGの行フィルターを同じバッファ内で復元します。
 * @param row フィルター番号を先頭に含む行
 * @param previous 直前の復元済み行
 * @param step 1画素を表すバイト数
 * @return なし
 */
function unfilter(row: Bytes, previous: Bytes, step: number): void {
  const filter = row[0];
  if (filter > 4) throw new HttpError(415, "Invalid PNG filter");
  for (let i = 1; i < row.length; i++) {
    const left = i > step ? row[i - step] : 0, up = previous[i] ?? 0, diagonal = i > step ? previous[i - step] ?? 0 : 0;
    let prediction = 0;
    if (filter === 1) prediction = left;
    if (filter === 2) prediction = up;
    if (filter === 3) prediction = (left + up) >>> 1;
    if (filter === 4) {
      const p = left + up - diagonal, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - diagonal);
      prediction = a <= b && a <= c ? left : b <= c ? up : diagonal;
    }
    row[i] += prediction;
  }
}

/**
 * PNGの行からサンプル値を読み取ります。
 * @param row 復元済み行
 * @param index サンプルの位置
 * @param depth サンプルのビット数
 * @return サンプル値
 */
function sample(row: Bytes, index: number, depth: number): number {
  if (depth === 8) return row[index + 1];
  return (row[1 + Math.floor(index * depth / 8)] >>> (8 - depth - index * depth % 8)) & ((1 << depth) - 1);
}

/**
 * PNGの1画素をRGBAの作業領域へ展開します。
 * @param png 画像のメタデータ
 * @param row 復元済み行
 * @param x 画素のX座標
 * @param out RGBAを格納する作業領域
 * @return なし
 */
function pixel(png: Png, row: Bytes, x: number, out: Float64Array): void {
  const i = x * png.channels, alpha = png.alpha;
  out[3] = 255;
  if (png.color === 0 || png.color === 4) {
    const gray = sample(row, i, png.depth);
    out[0] = out[1] = out[2] = Math.round(gray * 255 / ((1 << png.depth) - 1));
    if (png.color === 4) out[3] = row[i + 2];
    else if (alpha && gray === alpha[0] * 256 + alpha[1]) out[3] = 0;
  } else if (png.color === 3) {
    const entry = sample(row, x, png.depth), palette = png.palette!;
    if (entry * 3 + 2 >= palette.length) throw new HttpError(415, "PNG palette index out of range");
    for (let c = 0; c < 3; c++) out[c] = palette[entry * 3 + c];
    out[3] = alpha?.[entry] ?? 255;
  } else {
    for (let c = 0; c < 3; c++) out[c] = row[1 + i + c];
    if (png.color === 6) out[3] = row[i + 4];
    else if (alpha && out[0] === alpha[0] * 256 + alpha[1] && out[1] === alpha[2] * 256 + alpha[3] && out[2] === alpha[4] * 256 + alpha[5]) out[3] = 0;
  }
}

/**
 * PNGを行単位で展開しながら縮小し、元画像全体のRGBAを確保せずに復元します。
 * @param bytes PNGファイル
 * @param size 出力する長辺の上限
 * @return 縮小したRGBA画像
 */
export async function decodePng(bytes: Bytes, size: number): Promise<Image> {
  const png = inspect(bytes), output = fit(png.width, png.height, size);
  const stride = Math.ceil(png.width * png.channels * png.depth / 8), length = stride + 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let chunk = png.dataStart, chunkOffset = 0;
  const input = new ReadableStream<Bytes>({
    /**
     * 細かく分割されたIDATを最大16 KiBにまとめて展開ストリームへ渡します。
     * @param controller 圧縮データのストリーム制御
     * @return なし
     */
    pull(controller) {
      const data = new Uint8Array(16384);
      let written = 0;
      while (chunk < png.dataEnd && written < data.length) {
        const length = view.getUint32(chunk), count = Math.min(length - chunkOffset, data.length - written);
        data.set(bytes.subarray(chunk + 8 + chunkOffset, chunk + 8 + chunkOffset + count), written);
        written += count; chunkOffset += count;
        if (chunkOffset === length) { chunk += length + 12; chunkOffset = 0; }
      }
      if (written) controller.enqueue(data.subarray(0, written));
      if (chunk === png.dataEnd) controller.close();
    },
  });
  const reader = new RowReader(input.pipeThrough(new DecompressionStream("deflate")), length * png.height);
  let row = new Uint8Array(length), previous = new Uint8Array(png.height > 1 ? length : 0), targetY = 0;
  const data = new Uint8Array(output.width * output.height * 4), color = new Float64Array(4), sum = new Float64Array(4);
  try {
    for (let y = 0; y < png.height; y++) {
      await reader.fill(row);
      unfilter(row, previous, Math.max(1, Math.ceil(png.channels * png.depth / 8)));
      while (targetY < output.height) {
        const sy = position(targetY, png.height, output.height), y0 = Math.floor(sy), y1 = Math.min(png.height - 1, y0 + 1), fy = sy - y0;
        if (y1 > y) break;
        for (let x = 0; x < output.width; x++) {
          const sx = position(x, png.width, output.width), x0 = Math.floor(sx), fx = sx - x0, at = (targetY * output.width + x) * 4;
          if (fx === 0 && fy === 0) {
            pixel(png, y0 === y ? row : previous, x0, color);
            data.set(color, at);
          } else {
            sum.fill(0);
            for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
              pixel(png, (dy ? y1 : y0) === y ? row : previous, Math.min(png.width - 1, x0 + dx), color);
              const weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy), a = color[3] * weight;
              for (let c = 0; c < 3; c++) sum[c] += color[c] * a;
              sum[3] += a;
            }
            for (let c = 0; c < 3; c++) data[at + c] = sum[3] ? Math.round(sum[c] / sum[3]) : 0;
            data[at + 3] = Math.round(sum[3]);
          }
        }
        targetY++;
      }
      if (y + 1 < png.height) [row, previous] = [previous, row];
    }
    await reader.finish();
  } finally { await reader.close(); }
  return { ...output, data };
}
