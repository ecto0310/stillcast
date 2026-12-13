import { Application } from "./app.ts";
import { createWebpDecoder } from "./images/webp-codec.ts";
import type { Execution, Store } from "./model.ts";
import wasm from "../node_modules/@jsquash/webp/codec/dec/webp_dec.wasm";
import script from "../.generated/client.js.txt";

const application = new Application({ fetch, webp: createWebpDecoder(wasm), script });

export default {
  /**
   * Workersのキャッシュを用意してアプリケーションへリクエストを渡します。
   * @param request HTTPリクエスト
   * @param env Wranglerが生成した環境変数
   * @param execution Workersの実行コンテキスト
   * @return HTTPレスポンス
   */
  async fetch(request: Request, env: Env, execution: Execution): Promise<Response> {
    let store: Store | undefined;
    if (new URL(request.url).pathname === "/video.mp4") {
      try { store = await caches.open("stillcast"); }
      catch { console.warn(JSON.stringify({ event: "cache_open_failed" })); }
    }
    return application.handle(request, env, execution, store);
  },
};
