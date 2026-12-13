import { imageUrl } from "../source.ts";
import { checkSize } from "../images/geometry.ts";

/**
 * フォーム入力を検証し、MP4の再生URLを組み立てます。
 * @param origin 配信するWorkerのオリジン
 * @param source 入力された画像URL
 * @param size 出力する長辺の上限
 * @param allowlist 許可する画像ホストの一覧
 * @return クエリをエンコードしたMP4の絶対URL
 */
export function playbackUrl(origin: string, source: string, size: number, allowlist = ""): string {
  const base = new URL(origin), image = imageUrl(source.trim(), base.hostname, allowlist);
  const url = new URL("/video.mp4", base);
  url.search = new URLSearchParams({ url: image.href, size: String(checkSize(size)) }).toString();
  return url.href;
}
