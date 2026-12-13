import { HttpError } from "./errors.ts";
import { COMMON_HEADERS, videoResponse } from "./http.ts";
import { decodeImage } from "./images/index.ts";
import { checkSize } from "./images/geometry.ts";
import type { Bytes, Execution, FetchImage, Store, WebpDecoder } from "./model.ts";
import { BOOTSTRAP_URL, CACHE_SECONDS, OUTPUT_DEFAULT, VIDEO_BYTES } from "./settings.ts";
import { downloadImage, imageUrl } from "./source.ts";
import { readLimited } from "./streams.ts";
import { homePage } from "./ui/page.ts";
import { encodeVideo } from "./video/index.ts";

export interface Services {
  fetch: FetchImage;
  webp?: WebpDecoder;
  script: string;
}

export class Application {
  private services: Services;
  private converting = false;
  /**
   * HTTP処理と画像変換で使用する依存処理を設定します。
   * @param services 画像取得・WebPデコード・画面スクリプト
   * @return アプリケーションのインスタンス
   */
  constructor(services: Services) { this.services = services; }
  /**
   * URLとサイズからキャッシュ用の一意なキーを計算します。
   * @param source 正規化済み画像URL
   * @param size 出力の長辺
   * @param origin 配信するWorkerのオリジン
   * @param allowlist 取得先とリダイレクト先に適用する許可リスト
   * @return SHA-256を含むキャッシュURL
   */
  private async key(source: URL, size: number, origin: string, allowlist: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(["stillcast:mp4:2", source.href, size, allowlist]))));
    const hash = Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("");
    return new URL(`/_cache/${hash}`, origin).href;
  }
  /**
   * キャッシュを確認し、未保存の場合は同時変換を制限してMP4へ変換します。
   * @param source 取得対象の画像URL
   * @param size 出力する長辺
   * @param url 受信したWorkerのURL
   * @param allowlist 許可する画像ホストの一覧
   * @param store Workersのキャッシュ
   * @param execution レスポンス後の処理登録先
   * @return MP4ファイル
   */
  private async video(source: URL, size: number, url: URL, allowlist: string, store: Store | undefined, execution: Execution): Promise<Bytes> {
    const key = await this.key(source, size, url.origin, allowlist);
    if (store) {
      try {
        const hit = await store.match(key);
        if (hit) return await readLimited(hit.body, VIDEO_BYTES, Number(hit.headers.get("Content-Length")));
      } catch { console.warn(JSON.stringify({ event: "cache_read_failed" })); }
    }
    // 別リクエストのPromiseを待たず、画像の同時展開と待ち行列の蓄積を防ぎます。
    if (this.converting) throw new HttpError(503, "Another image conversion is in progress; retry shortly");
    this.converting = true;
    try {
      const bytes = await downloadImage(source, url.hostname, allowlist, this.services.fetch);
      const image = await decodeImage(bytes, size, this.services.webp), video = encodeVideo(image, size);
      if (store) {
        const response = new Response(video, { headers: { "Content-Type": "video/mp4", "Content-Length": String(video.length), "Cache-Control": `public, max-age=${CACHE_SECONDS}` } });
        execution.waitUntil(store.put(key, response).catch(() => { console.warn(JSON.stringify({ event: "cache_write_failed" })); }));
      }
      return video;
    } finally { this.converting = false; }
  }
  /**
   * トップページ・スクリプト・MP4のリクエストを処理します。
   * @param request 受信したHTTPリクエスト
   * @param env Wranglerから生成した環境変数
   * @param execution レスポンス後の処理登録先
   * @param store 任意のMP4キャッシュ
   * @return HTTPレスポンス
   */
  async handle(request: Request, env: Env, execution: Execution, store?: Store): Promise<Response> {
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...COMMON_HEADERS,
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS", "Access-Control-Allow-Headers": "Range" } });
      if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed\n", { status: 405, headers: { ...COMMON_HEADERS, Allow: "GET, HEAD, OPTIONS" } });
      const url = new URL(request.url), allowlist = env.ALLOWED_IMAGE_HOSTS ?? "";
      if (url.pathname === "/") return new Response(request.method === "HEAD" ? null : homePage(allowlist), { headers: {
        ...COMMON_HEADERS, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'unsafe-inline' ${BOOTSTRAP_URL}; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
      } });
      if (url.pathname === "/generator.js") return new Response(request.method === "HEAD" ? null : this.services.script, { headers: {
        ...COMMON_HEADERS, "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store",
      } });
      if (url.pathname !== "/video.mp4") throw new HttpError(404, "Not found");
      for (const name of url.searchParams.keys()) {
        if (!["url", "size"].includes(name) || url.searchParams.getAll(name).length !== 1) throw new HttpError(400, "Unknown or duplicate query parameter");
      }
      const source = imageUrl(url.searchParams.get("url"), url.hostname, allowlist), rawSize = url.searchParams.get("size") ?? String(OUTPUT_DEFAULT);
      if (!/^\d{2,4}$/.test(rawSize)) throw new HttpError(400, "size must be 16 to 1280");
      const size = checkSize(Number(rawSize));
      return videoResponse(request, await this.video(source, size, url, allowlist, store, execution));
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(JSON.stringify({ event: "request_failed", message: error instanceof Error ? error.message : "Unknown error" }));
      return new Response(request.method === "HEAD" ? null : `${status === 500 ? "Internal server error" : (error as HttpError).message}\n`, {
        status, headers: { ...COMMON_HEADERS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store",
          ...(status === 503 ? { "Retry-After": "1" } : {}) },
      });
    }
  }
}
