import type { Bytes } from "../model.ts";

export class NalWriter {
  private storage: Bytes;
  private length = 0;
  private bitsUsed = 0;
  /**
   * H.264のビット列を書き込む領域を用意します。
   * @param capacity 初期バイト容量
   * @return ライターのインスタンス
   */
  constructor(capacity = 128) { this.storage = new Uint8Array(capacity); }
  /**
   * 必要な分の書き込み領域を確保します。
   * @param count 追加するバイト数
   * @return なし
   */
  private reserve(count: number): void {
    if (this.length + count <= this.storage.length) return;
    const next = new Uint8Array(Math.max(this.length + count, this.storage.length * 2));
    next.set(this.storage); this.storage = next;
  }
  /**
   * 指定した下位ビットを上位から順に格納します。
   * @param value 格納する整数
   * @param count 格納するビット数
   * @return なし
   */
  write(value: number, count = 1): void {
    for (let bit = count - 1; bit >= 0; bit--) {
      if (!this.bitsUsed) { this.reserve(1); this.storage[this.length++] = 0; }
      this.storage[this.length - 1] |= ((value >>> bit) & 1) << (7 - this.bitsUsed);
      this.bitsUsed = (this.bitsUsed + 1) & 7;
    }
  }
  /**
   * 符号なしExp-Golomb値を格納します。
   * @param value 非負整数
   * @return なし
   */
  unsigned(value: number): void {
    const coded = value + 1, width = 32 - Math.clz32(coded);
    this.write(0, width - 1); this.write(coded, width);
  }
  /**
   * 符号付きExp-Golomb値を格納します。
   * @param value 格納する整数
   * @return なし
   */
  signed(value: number): void { this.unsigned(value > 0 ? 2 * value - 1 : -2 * value); }
  /**
   * ゼロを補ってバイト境界へ整列します。
   * @return なし
   */
  align(): void { while (this.bitsUsed) this.write(0); }
  /**
   * 整列済み位置へPCMの画素データを書き込みます。
   * @param data 格納する画素データ
   * @return なし
   */
  append(data: Bytes): void {
    if (this.bitsUsed) throw new Error("PCM data must be byte-aligned");
    this.reserve(data.length); this.storage.set(data, this.length); this.length += data.length;
  }
  /**
   * 終端とエミュレーション防止処理を加えてNALを完成させます。
   * @param header NALの種別を表すバイト
   * @return NALユニット
   */
  finish(header: number): Bytes {
    this.write(1); this.align();
    const result = new Uint8Array(1 + this.length + Math.ceil(this.length / 2));
    let at = 1, zeros = 0;
    result[0] = header;
    for (const byte of this.storage.subarray(0, this.length)) {
      if (zeros === 2 && byte <= 3) { result[at++] = 3; zeros = 0; }
      result[at++] = byte;
      zeros = byte === 0 ? zeros + 1 : 0;
    }
    return result.subarray(0, at);
  }
}
