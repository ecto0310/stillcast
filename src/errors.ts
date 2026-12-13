export class HttpError extends Error {
  readonly status: number;
  /**
   * HTTPのステータスと利用者向けのエラーメッセージを保持します。
   * @param status HTTPステータス
   * @param message エラーの説明
   * @return エラーのインスタンス
   */
  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}
