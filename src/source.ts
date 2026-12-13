import { HttpError } from "./errors.ts";
import type { Bytes, FetchImage } from "./model.ts";
import { INPUT_BYTES } from "./settings.ts";
import { readLimited } from "./streams.ts";

/**
 * 取得先をHTTPSの公開ホスト名に限定し、許可リストを適用します。
 * @param input 検証対象のURL
 * @param workerHost Worker自身のホスト名
 * @param allowlist 許可するホストのカンマ区切り一覧
 * @return ホスト名とフラグメントを正規化したURL
 */
export function imageUrl(input: string | null, workerHost: string, allowlist = ""): URL {
  let url: URL;
  try { if (input === null) throw new Error(); url = new URL(input); }
  catch { throw new HttpError(400, "url must be an absolute HTTPS image URL"); }
  const host = url.hostname.toLowerCase().replace(/\.$/, ""), labels = host.split(".");
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") ||
      host === workerHost.toLowerCase().replace(/\.$/, "") || labels.length < 2 ||
      !labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(labels.at(-1) ?? "") || ["localhost", "local", "internal", "test", "invalid", "onion"].includes(labels.at(-1) ?? "")) {
    throw new HttpError(400, "Image URL must use a public HTTPS hostname and port 443");
  }
  const allowed = allowlist.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(host)) throw new HttpError(403, "Image host is not allowed");
  url.hostname = host; url.hash = "";
  return url;
}

/**
 * 取得先と移動先を検証しながら、画像を16 MiB以内で取得します。
 * @param source 検証済みの取得先
 * @param workerHost Workerのホスト名
 * @param allowlist 許可する画像ホストの一覧
 * @param request HTTPリクエストの実装
 * @return 取得した画像データ
 */
export async function downloadImage(source: URL, workerHost: string, allowlist: string, request: FetchImage): Promise<Bytes> {
  const signal = AbortSignal.timeout(10_000);
  let current = source;
  try {
    for (let redirect = 0; redirect <= 3; redirect++) {
      const response = await request(current.href, { redirect: "manual", signal,
        headers: { Accept: "image/png,image/jpeg,image/webp", "User-Agent": "stillcast/0.1" } });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel().catch(() => {});
        const location = response.headers.get("Location");
        if (!location || redirect === 3) throw new HttpError(502, "Image redirect limit exceeded");
        current = imageUrl(new URL(location, current).href, workerHost, allowlist);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new HttpError(502, `Image host returned HTTP ${response.status}`);
      }
      const length = Number(response.headers.get("Content-Length"));
      if (length > INPUT_BYTES) { await response.body?.cancel().catch(() => {}); throw new HttpError(413, "Image exceeds 16 MiB"); }
      return await readLimited(response.body, INPUT_BYTES, length);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, "Could not fetch image within 10 seconds");
  }
  throw new HttpError(502, "Image redirect limit exceeded");
}
