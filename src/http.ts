import type { Bytes } from "./model.ts";
import { CACHE_SECONDS } from "./settings.ts";

export const COMMON_HEADERS = { "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" };

/**
 * MP4へ単一バイト範囲とHEADのHTTP処理を適用します。
 * @param request 受信したリクエスト
 * @param bytes MP4全体のデータ
 * @return 全体・部分データ・範囲エラーのレスポンス
 */
export function videoResponse(request: Request, bytes: Bytes): Response {
  const headers = new Headers({ ...COMMON_HEADERS, "Content-Type": "video/mp4", "Content-Length": String(bytes.length),
    "Accept-Ranges": "bytes", "Cache-Control": `public, max-age=${CACHE_SECONDS}` });
  const range = request.method === "GET" ? request.headers.get("Range") : null;
  if (!range) return new Response(request.method === "HEAD" ? null : bytes, { headers });
  const match = /^bytes=(\d*)-(\d*)$/.exec(range), total = BigInt(bytes.length);
  let start = 0n, end = total - 1n, valid = Boolean(match && (match[1] || match[2]));
  if (match && valid) {
    if (!match[1]) { const suffix = BigInt(match[2]); start = suffix >= total ? 0n : total - suffix; valid = suffix > 0n; }
    else { start = BigInt(match[1]); if (match[2]) { const last = BigInt(match[2]); end = last < end ? last : end; } }
  }
  if (!valid || start > end || start >= total) {
    headers.set("Content-Range", `bytes */${total}`); headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${total}`); headers.set("Content-Length", String(end - start + 1n));
  return new Response(bytes.subarray(Number(start), Number(end + 1n)), { status: 206, headers });
}
