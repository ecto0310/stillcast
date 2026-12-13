import type { Bytes } from "../model.ts";
import { VIDEO_SECONDS } from "../settings.ts";
import { NalWriter } from "./bits.ts";
import { join, words } from "./bytes.ts";

/**
 * 出力寸法と1fpsの色・時刻情報をH.264のSPSへ記録します。
 * @param width 表示幅
 * @param height 表示高さ
 * @return SPSのNALユニット
 */
function sequenceParameters(width: number, height: number): Bytes {
  const w = Math.ceil(width / 16), h = Math.ceil(height / 16), bits = new NalWriter();
  bits.write(66, 8); bits.write(0xc0, 8); bits.write(w * h <= 3600 ? 31 : 40, 8);
  bits.unsigned(0); bits.unsigned(0); bits.unsigned(2); bits.unsigned(1); bits.write(0);
  bits.unsigned(w - 1); bits.unsigned(h - 1); bits.write(1); bits.write(1);
  const cropped = width !== w * 16 || height !== h * 16;
  bits.write(Number(cropped));
  if (cropped) { bits.unsigned(0); bits.unsigned((w * 16 - width) / 2); bits.unsigned(0); bits.unsigned((h * 16 - height) / 2); }
  bits.write(1); bits.write(0); bits.write(0);
  bits.write(1); bits.write(5, 3); bits.write(0); bits.write(1);
  bits.write(6, 8); bits.write(6, 8); bits.write(6, 8);
  bits.write(0); bits.write(1); bits.write(1, 32); bits.write(2, 32); bits.write(1);
  bits.write(0); bits.write(0); bits.write(0); bits.write(0);
  return bits.finish(0x67);
}

/**
 * BaselineのI_PCMとPスキップに必要なPPSを作成します。
 * @return PPSのNALユニット
 */
function pictureParameters(): Bytes {
  const bits = new NalWriter();
  bits.unsigned(0); bits.unsigned(0); bits.write(0); bits.write(0); bits.unsigned(0);
  bits.unsigned(0); bits.unsigned(0); bits.write(0); bits.write(0, 2);
  bits.signed(0); bits.signed(0); bits.signed(0); bits.write(1); bits.write(0); bits.write(0);
  return bits.finish(0x68);
}

/**
 * NALへMP4用の長さプレフィックスを追加します。
 * @param nal NALユニット
 * @return 長さ付きのサンプル
 */
function sample(nal: Bytes): Bytes { return join(words(nal.length), nal); }

/**
 * 静止画を1枚のI_PCMフレームと5枚のPスキップフレームへ符号化します。
 * @param yuv 16ピクセル境界に揃えたYUV420のデータ
 * @param width 表示する幅
 * @param height 表示する高さ
 * @return SPS・PPS・6秒分のサンプル
 */
export function encodeH264(yuv: Bytes, width: number, height: number): { sps: Bytes; pps: Bytes; samples: Bytes[] } {
  const columns = Math.ceil(width / 16), rows = Math.ceil(height / 16), stride = columns * 16, plane = stride * rows * 16;
  const key = new NalWriter(yuv.length + columns * rows * 2 + 64);
  key.unsigned(0); key.unsigned(2); key.unsigned(0); key.write(0, 4); key.unsigned(0);
  key.write(0); key.write(0); key.signed(0); key.unsigned(1);
  for (let by = 0; by < rows; by++) for (let bx = 0; bx < columns; bx++) {
    key.unsigned(25); key.align();
    for (let y = 0; y < 16; y++) {
      const offset = (by * 16 + y) * stride + bx * 16;
      key.append(yuv.subarray(offset, offset + 16));
    }
    for (let component = 0; component < 2; component++) for (let y = 0; y < 8; y++) {
      const offset = plane + component * plane / 4 + (by * 8 + y) * stride / 2 + bx * 8;
      key.append(yuv.subarray(offset, offset + 8));
    }
  }
  const samples = [sample(key.finish(0x65))];
  for (let frame = 1; frame < VIDEO_SECONDS; frame++) {
    const skip = new NalWriter();
    skip.unsigned(0); skip.unsigned(0); skip.unsigned(0); skip.write(frame, 4);
    skip.write(0); skip.write(0); skip.write(0); skip.signed(0); skip.unsigned(1); skip.unsigned(columns * rows);
    samples.push(sample(skip.finish(0x41)));
  }
  return { sps: sequenceParameters(width, height), pps: pictureParameters(), samples };
}
