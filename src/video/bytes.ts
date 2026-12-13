import type { Bytes } from "../model.ts";

/**
 * 複数のバイト列を単一の連続領域へコピーします。
 * @param parts 連結するデータ
 * @return 連結済みデータ
 */
export function join(...parts: Bytes[]): Bytes {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { result.set(part, at); at += part.length; }
  return result;
}

/**
 * 整数をビッグエンディアンの32ビット値へ変換します。
 * @param values 変換する整数
 * @return 変換したバイト列
 */
export function words(...values: number[]): Bytes {
  const data = new Uint8Array(values.length * 4), view = new DataView(data.buffer);
  for (let i = 0; i < values.length; i++) view.setUint32(i * 4, values[i]);
  return data;
}

/**
 * 整数をビッグエンディアンの16ビット値へ変換します。
 * @param values 変換する整数
 * @return 変換したバイト列
 */
export function shorts(...values: number[]): Bytes {
  const data = new Uint8Array(values.length * 2), view = new DataView(data.buffer);
  for (let i = 0; i < values.length; i++) view.setUint16(i * 2, values[i]);
  return data;
}

/**
 * 識別子をUTF-8のバイト列へ変換します。
 * @param value 識別子またはトラック名
 * @return 変換したバイト列
 */
export function text(value: string): Bytes { return new TextEncoder().encode(value); }
