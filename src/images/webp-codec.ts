import moduleFactory from "@jsquash/webp/codec/dec/webp_dec.js";
import type { WebpDecoder } from "../model.ts";
import { HttpError } from "../errors.ts";

/**
 * リクエストごとにWasmのメモリを確保するWebPデコーダーを作成します。
 * @param binary バンドルされたコンパイル済みWasmモジュール
 * @return 外部通信を行わないWebPデコーダー
 */
export function createWebpDecoder(binary: WebAssembly.Module): WebpDecoder {
  /**
   * WebPを展開し、Wasmメモリを保持しないRGBA画像を返します。
   * @param bytes ヘッダー検証済みのWebP
   * @return RGBA画像
   */
  return async function decodeWebp(bytes) {
    const codec = await moduleFactory({
      noInitialRun: true,
      /**
       * 配布済みのWasmを動的コンパイルや取得なしでインスタンス化します。
       * @param imports Wasmが利用するJavaScript関数
       * @param complete 作成したインスタンスの通知先
       * @return Wasmの公開関数
       */
      instantiateWasm(imports: WebAssembly.Imports, complete: (instance: WebAssembly.Instance) => void) {
        const instance = new WebAssembly.Instance(binary, imports);
        complete(instance);
        return instance.exports;
      },
    });
    const result = codec.decode(bytes);
    if (!result) throw new HttpError(415, "Invalid WebP pixels");
    return { width: result.width, height: result.height,
      data: new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength) };
  };
}
