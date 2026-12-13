import { HttpError } from "../errors.ts";
import { playbackUrl } from "./urls.ts";

/**
 * URL生成フォームに必要なDOM要素を取得します。
 * @param id 要素のID
 * @return 取得したDOM要素
 */
function element<T extends HTMLElement>(id: string): T {
  const found = document.querySelector<T>(`#${id}`);
  if (!found) throw new Error(`Missing form element: ${id}`);
  return found;
}

const form = element<HTMLFormElement>("url-form"), input = element<HTMLInputElement>("image-url"), size = element<HTMLSelectElement>("image-size");
const result = element<HTMLElement>("result"), output = element<HTMLTextAreaElement>("playback-url"), copy = element<HTMLButtonElement>("copy-url");
const preview = element<HTMLAnchorElement>("preview-link"), status = element<HTMLElement>("status");

/**
 * フォーム入力の変更時に古いURLと通知を消去します。
 * @return なし
 */
function reset(): void {
  result.hidden = true; output.value = ""; preview.removeAttribute("href");
  status.textContent = ""; status.dataset.state = ""; copy.textContent = "コピー";
}

/**
 * 入力された画像URLからMP4の再生URLを生成します。
 * @param event フォームの送信イベント
 * @return なし
 */
function generate(event: SubmitEvent): void {
  event.preventDefault(); reset();
  try {
    const url = playbackUrl(window.location.origin, input.value, Number(size.value), form.dataset.allowedHosts ?? "");
    output.value = url; preview.href = url; result.hidden = false;
    status.textContent = "再生URLを生成しました。コピーしてVRCの動画プレイヤーに入力してください。";
  } catch (error) {
    status.dataset.state = "error";
    status.textContent = error instanceof HttpError && error.status === 403
      ? "この画像の取得先は許可されていません。利用できるホストを確認してください。"
      : "HTTPSの公開画像URLを入力してください。認証情報付きURLやローカルアドレスは使用できません。";
  }
}

/**
 * 再生URLをコピーし、利用できない場合は手動コピー用に選択します。
 * @return コピー処理の完了
 */
async function copyUrl(): Promise<void> {
  const value = output.value;
  if (!value) return;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard is unavailable");
    await navigator.clipboard.writeText(value);
    if (output.value !== value) return;
    copy.textContent = "コピーしました"; status.dataset.state = ""; status.textContent = "再生URLをコピーしました。";
  } catch {
    if (output.value !== value) return;
    output.focus(); output.select(); status.dataset.state = "error";
    status.textContent = "自動コピーできませんでした。選択されたURLを手動でコピーしてください。";
  }
}

form.addEventListener("submit", generate);
form.addEventListener("input", reset);
copy.addEventListener("click", copyUrl);
