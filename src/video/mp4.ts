import type { Bytes } from "../model.ts";
import { VIDEO_SECONDS } from "../settings.ts";
import { join, shorts, text, words } from "./bytes.ts";

const TIMESCALE = 90_000;

/**
 * 長さと種類を付けてMP4のボックスを構築します。
 * @param kind 4文字のボックス種別
 * @param parts 格納するデータ
 * @return MP4ボックス
 */
function box(kind: string, ...parts: Bytes[]): Bytes {
  const size = 8 + parts.reduce((sum, part) => sum + part.length, 0);
  return join(words(size), text(kind), ...parts);
}

/**
 * バージョンとフラグを含むFullBoxを構築します。
 * @param kind ボックス種別
 * @param flags バージョンとフラグの32ビット値
 * @param parts 格納するデータ
 * @return FullBox
 */
function full(kind: string, flags: number, ...parts: Bytes[]): Bytes { return box(kind, words(flags), ...parts); }

/**
 * トラックの変換行列を生成します。
 * @return 拡大や回転を行わない単位行列
 */
function identity(): Bytes { return words(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000); }

/**
 * 再生時間と先頭のサンプル表を持つ通常のMP4を生成します。
 * @param width 映像の幅
 * @param height 映像の高さ
 * @param sps H.264のシーケンス設定
 * @param pps H.264のピクチャ設定
 * @param samples 1秒ごとのH.264サンプル
 * @return 単一ファイルとして再生できるMP4
 */
export function muxMp4(width: number, height: number, sps: Bytes, pps: Bytes, samples: Bytes[]): Bytes {
  if (samples.length !== VIDEO_SECONDS) throw new Error("Expected six video samples");
  const duration = VIDEO_SECONDS * TIMESCALE;
  const ftyp = box("ftyp", text("isom"), words(0x200), text("isomiso2avc1mp41"));
  /**
   * メディアデータの位置を指定してmoovを構築します。
   * @param offset サンプルデータの開始位置
   * @return 再生情報とサンプル表のボックス
   */
  function movie(offset: number): Bytes {
    const mvhd = full("mvhd", 0, words(0, 0, TIMESCALE, duration, 0x10000), shorts(0x100, 0), new Uint8Array(8), identity(), new Uint8Array(24), words(2));
    const tkhd = full("tkhd", 7, words(0, 0, 1, 0, duration), new Uint8Array(8), shorts(0, 0, 0, 0), identity(), words(width << 16, height << 16));
    const mdhd = full("mdhd", 0, words(0, 0, TIMESCALE, duration), shorts(0x55c4, 0));
    const hdlr = full("hdlr", 0, words(0), text("vide"), new Uint8Array(12), text("stillcast\0"));
    const avcc = box("avcC", new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1]), shorts(sps.length), sps, new Uint8Array([1]), shorts(pps.length), pps);
    const avc1 = box("avc1", new Uint8Array(6), shorts(1), new Uint8Array(16), shorts(width, height),
      words(0x480000, 0x480000, 0), shorts(1), new Uint8Array(32), shorts(0x18, 0xffff), avcc);
    const table = box("stbl", full("stsd", 0, words(1), avc1), full("stts", 0, words(1, samples.length, TIMESCALE)),
      full("stsc", 0, words(1, 1, samples.length, 1)), full("stsz", 0, words(0, samples.length, ...samples.map((value) => value.length))),
      full("stco", 0, words(1, offset)), full("stss", 0, words(1, 1)));
    const dinf = box("dinf", full("dref", 0, words(1), full("url ", 1)));
    const minf = box("minf", full("vmhd", 1, shorts(0, 0, 0, 0)), dinf, table);
    return box("moov", mvhd, box("trak", tkhd, box("mdia", mdhd, hdlr, minf)));
  }
  const header = movie(0), offset = ftyp.length + header.length + 8;
  return join(ftyp, movie(offset), box("mdat", ...samples));
}
