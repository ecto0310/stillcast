import { HttpError } from "../errors.ts";
import { INPUT_PIXELS, OUTPUT_MAX, OUTPUT_MIN } from "../settings.ts";
import type { Image } from "../model.ts";

/**
 * 入力寸法を共通の画素数制限で検証します。
 * @param width 入力の幅
 * @param height 入力の高さ
 * @return なし
 */
export function checkPixels(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > INPUT_PIXELS) {
    throw new HttpError(413, "Image must contain 1 to 9,000,000 pixels");
  }
}

/**
 * 出力サイズの指定を検証します。
 * @param size 指定された長辺の上限
 * @return 検証済みのサイズ
 */
export function checkSize(size: number): number {
  if (!Number.isInteger(size) || size < OUTPUT_MIN || size > OUTPUT_MAX) throw new HttpError(400, "size must be 16 to 1280");
  return size;
}

/**
 * 長辺の上限に収めた偶数の出力寸法を計算します。
 * @param width 元画像の幅
 * @param height 元画像の高さ
 * @param size 長辺の上限
 * @return 最小2ピクセルの幅と高さ
 */
export function fit(width: number, height: number, size: number): { width: number; height: number } {
  checkPixels(width, height); checkSize(size);
  const ratio = Math.min(1, size / Math.max(width, height));
  return { width: Math.max(2, Math.floor(width * ratio / 2) * 2), height: Math.max(2, Math.floor(height * ratio / 2) * 2) };
}

/**
 * 出力座標に対応する元画像の補間位置を計算します。
 * @param index 出力側の座標
 * @param source 元画像の辺の長さ
 * @param target 出力画像の辺の長さ
 * @return 境界内に収めた補間位置
 */
export function position(index: number, source: number, target: number): number {
  return Math.max(0, Math.min(source - 1, (index + 0.5) * source / target - 0.5));
}

/**
 * RGBA画像を透過度を考慮した双線形補間で縮小します。
 * @param image 展開した画像
 * @param size 出力する長辺の上限
 * @return 出力寸法に収めた画像
 */
export function resize(image: Image, size: number): Image {
  const { width, height } = fit(image.width, image.height, size);
  if (image.data.length !== image.width * image.height * 4) throw new HttpError(415, "Invalid RGBA buffer");
  if (width === image.width && height === image.height) return image;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = position(y, image.height, height), y0 = Math.floor(sy), fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = position(x, image.width, width), x0 = Math.floor(sx), fx = sx - x0;
      let red = 0, green = 0, blue = 0, alpha = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const i = (Math.min(image.height - 1, y0 + dy) * image.width + Math.min(image.width - 1, x0 + dx)) * 4;
        const weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy), a = image.data[i + 3] * weight;
        red += image.data[i] * a; green += image.data[i + 1] * a; blue += image.data[i + 2] * a; alpha += a;
      }
      const out = (y * width + x) * 4;
      data[out] = alpha ? Math.round(red / alpha) : 0;
      data[out + 1] = alpha ? Math.round(green / alpha) : 0;
      data[out + 2] = alpha ? Math.round(blue / alpha) : 0;
      data[out + 3] = Math.round(alpha);
    }
  }
  return { width, height, data };
}
