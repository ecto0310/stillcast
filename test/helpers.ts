import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import type { Bytes, Image } from "../src/model.ts";

export const rgbaPixels = new Uint8Array([255,0,0,255, 0,255,0,255, 0,0,255,128, 255,255,255,0]);

/**
 * 画像や参照動画の固定データを読み込みます。
 * @param name 固定データのファイル名
 * @return ファイルのバイト列
 */
export function fixture(name: string): Bytes { return new Uint8Array(readFileSync(new URL(`fixtures/${name}`, import.meta.url))); }

/**
 * 色・透過・端数寸法を含む動画検証用画像を作成します。
 * @return 50×34のRGBA画像
 */
export function sampleImage(): Image {
  const width = 50, height = 34, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    data.set(x < 25 ? [255, 0, 0, 255] : y < 17 ? [0, 255, 0, 255] : [0, 0, 255, 128], (y * width + x) * 4);
  }
  return { width, height, data };
}

/**
 * 仕様テスト用のPNGチャンクをNodeのCRC実装で構築します。
 * @param kind チャンク種別
 * @param data チャンクデータ
 * @return PNGチャンク
 */
export function pngChunk(kind: string, data: Uint8Array): Buffer {
  const output = Buffer.alloc(data.length + 12);
  output.writeUInt32BE(data.length); output.write(kind, 4); output.set(data, 8);
  output.writeUInt32BE(crc32(output.subarray(4, output.length - 4)), output.length - 4);
  return output;
}

/**
 * 指定した画素とフィルターから非インターレースPNGを構築します。
 * @param width 元画像の幅
 * @param height 元画像の高さ
 * @param pixels RGBA画素または走査行ごとの固定値
 * @param filters 各行に使用するPNGフィルター
 * @param extra 展開ストリーム末尾へ加えるテスト用バイト数
 * @return PNGのバイト列
 */
export function makePng(width: number, height: number, pixels: Uint8Array | number = 255, filters: number[] = [0], extra = 0): Bytes {
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const stride = width * 4, raw = Buffer.alloc((stride + 1) * height + extra);
  for (let y = 0; y < height; y++) {
    const filter = filters[y % filters.length], at = y * (stride + 1); raw[at] = filter;
    for (let x = 0; x < stride; x++) {
      const value = typeof pixels === "number" ? pixels : pixels[y * stride + x];
      const left = x >= 4 ? typeof pixels === "number" ? pixels : pixels[y * stride + x - 4] : 0;
      const up = y > 0 ? typeof pixels === "number" ? pixels : pixels[(y - 1) * stride + x] : 0;
      const diagonal = y > 0 && x >= 4 ? typeof pixels === "number" ? pixels : pixels[(y - 1) * stride + x - 4] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      if (filter === 2) predictor = up;
      if (filter === 3) predictor = Math.floor((left + up) / 2);
      if (filter === 4) {
        const p = left + up - diagonal, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - diagonal);
        predictor = a <= b && a <= c ? left : b <= c ? up : diagonal;
      }
      raw[at + x + 1] = value - predictor;
    }
  }
  const compressed = deflateSync(raw), middle = Math.floor(compressed.length / 2);
  return new Uint8Array(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk("IHDR", header),
    pngChunk("IDAT", compressed.subarray(0, middle)), pngChunk("IDAT", compressed.subarray(middle)), pngChunk("IEND", new Uint8Array())]));
}

export interface Mp4Box { kind: string; at: number; size: number; payload: Bytes }

/**
 * 指定された範囲のMP4ボックスを独立に読み取ります。
 * @param bytes MP4または参照データ
 * @param start 解析開始位置
 * @param end 解析終了位置
 * @return 検証済みのボックス一覧
 */
export function boxes(bytes: Bytes, start = 0, end = bytes.length): Mp4Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), found: Mp4Box[] = [];
  for (let at = start; at < end;) {
    assert.ok(at + 8 <= end);
    const size = view.getUint32(at); assert.ok(size >= 8 && at + size <= end);
    found.push({ kind: new TextDecoder().decode(bytes.subarray(at + 4, at + 8)), at, size, payload: bytes.subarray(at + 8, at + size) });
    at += size;
  }
  return found;
}

/**
 * ボックス名の経路を指定してMP4内の項目を取得します。
 * @param bytes 解析するMP4
 * @param path ボックス名の経路
 * @return 見つかったボックス
 */
export function findBox(bytes: Bytes, path: string[]): Mp4Box {
  let children = boxes(bytes), found: Mp4Box | undefined;
  for (const kind of path) {
    found = children.find((value) => value.kind === kind); assert.ok(found, kind);
    const skip = kind === "stsd" ? 8 : kind === "avc1" ? 78 : 0;
    children = path.at(-1) === kind ? [] : boxes(bytes, found.at + 8 + skip, found.at + found.size);
  }
  assert.ok(found); return found;
}

export class MemoryStore {
  entries = new Map<string, Response>();
  /**
   * テスト用キャッシュのレスポンスを複製して返します。
   * @param key キャッシュURL
   * @return 保存したレスポンスまたはundefined
   */
  async match(key: string): Promise<Response | undefined> { return this.entries.get(key)?.clone(); }
  /**
   * テスト用キャッシュへレスポンスを保存します。
   * @param key キャッシュURL
   * @param response 保存対象
   * @return 保存の完了
   */
  async put(key: string, response: Response): Promise<void> { this.entries.set(key, response.clone()); }
}

/**
 * 色形式を指定した2×2のPNGを構築します。
 * @param depth 1サンプルのビット数
 * @param color PNGの色形式
 * @param rows フィルター番号付き走査行
 * @param ancillary 透過情報などの追加チャンク
 * @return テスト用PNG
 */
export function typedPng(depth: number, color: number, rows: Uint8Array, ancillary: Buffer[] = []): Bytes {
  const header = Buffer.alloc(13); header.writeUInt32BE(2); header.writeUInt32BE(2, 4); header[8] = depth; header[9] = color;
  return new Uint8Array(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk("IHDR", header), ...ancillary,
    pngChunk("IDAT", deflateSync(rows)), pngChunk("IEND", new Uint8Array())]));
}
