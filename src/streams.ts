import { HttpError } from "./errors.ts";
import type { Bytes } from "./model.ts";

/**
 * ストリームを容量制限付きで読み込み、チャンクを保持せず単一バッファへ格納します。
 * @param body 読み込む本文
 * @param limit 許可する最大バイト数
 * @param hint Content-Lengthなどから得た初期容量の候補
 * @return 読み込んだ範囲のバイト列
 */
export async function readLimited(body: ReadableStream<Bytes> | null, limit: number, hint = 0): Promise<Bytes> {
  if (!body) throw new HttpError(502, "Image response has no body");
  const initial = Number.isSafeInteger(hint) && hint > 0 && hint <= limit ? hint : Math.min(65536, limit);
  let output = new Uint8Array(initial), length = 0;
  const reader = body.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return output.subarray(0, length);
      if (value.length > limit - length) throw new HttpError(413, "Image exceeds the byte limit");
      if (length + value.length > output.length) {
        const next = new Uint8Array(Math.min(limit, Math.max(length + value.length, output.length * 2)));
        next.set(output.subarray(0, length));
        output = next;
      }
      output.set(value, length);
      length += value.length;
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
}

export class RowReader {
  private reader: ReadableStreamDefaultReader<Bytes>;
  private pending: Bytes = new Uint8Array();
  private offset = 0;
  private received = 0;
  private limit: number;
  /**
   * PNGの展開結果を行単位で読むためのリーダーを作成します。
   * @param stream 展開後のストリーム
   * @param limit ヘッダーから計算した展開後のバイト数
   * @return 行リーダーのインスタンス
   */
  constructor(stream: ReadableStream<Bytes>, limit: number) {
    this.reader = stream.getReader();
    this.limit = limit;
  }
  /**
   * 次のチャンクを取得し、過剰な展開データを拒否します。
   * @return 次のチャンクが存在するか
   */
  private async next(): Promise<boolean> {
    const result = await this.reader.read();
    if (result.done) return false;
    this.received += result.value.length;
    if (this.received > this.limit) throw new HttpError(413, "PNG expands beyond its declared dimensions");
    this.pending = result.value;
    this.offset = 0;
    return true;
  }
  /**
   * 指定された行バッファを、チャンクの境界に依存せず満たします。
   * @param target 格納先の行バッファ
   * @return 行の読み込み完了
   */
  async fill(target: Bytes): Promise<void> {
    let written = 0;
    while (written < target.length) {
      if (this.offset === this.pending.length && !(await this.next())) throw new HttpError(415, "Truncated PNG pixels");
      const count = Math.min(target.length - written, this.pending.length - this.offset);
      target.set(this.pending.subarray(this.offset, this.offset + count), written);
      written += count; this.offset += count;
    }
  }
  /**
   * 画素の読み込み後に余分なデータが残っていないことを確認します。
   * @return 終端の検証完了
   */
  async finish(): Promise<void> {
    if (this.offset !== this.pending.length || await this.next()) throw new HttpError(415, "Unexpected PNG pixels");
    if (this.received !== this.limit) throw new HttpError(415, "Invalid PNG pixel length");
  }
  /**
   * 展開ストリームを終了してロックを解放します。
   * @return 終了処理の完了
   */
  async close(): Promise<void> {
    await this.reader.cancel().catch(() => {});
    this.reader.releaseLock();
  }
}
