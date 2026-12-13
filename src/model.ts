export type Bytes = Uint8Array<ArrayBuffer>;
export interface Image { width: number; height: number; data: Bytes }

/**
 * 静止WebPをRGBA画像へ展開します。
 * @param bytes 検証済みのWebPデータ
 * @return 展開された画像
 */
export type WebpDecoder = (bytes: Bytes) => Promise<Image>;

/**
 * 画像取得用のHTTPリクエストを実行します。
 * @param url 検証済みの取得先
 * @param options タイムアウトとリダイレクト制限
 * @return 取得したレスポンス
 */
export type FetchImage = (url: string, options: RequestInit) => Promise<Response>;

export interface Store {
  /**
   * URLに対応するキャッシュを取得します。
   * @param key キャッシュのURL
   * @return 保存済みレスポンス、未保存ならundefined
   */
  match(key: string): Promise<Response | undefined>;
  /**
   * レスポンスをキャッシュへ保存します。
   * @param key キャッシュのURL
   * @param response 保存するレスポンス
   * @return 保存の完了
   */
  put(key: string, response: Response): Promise<void>;
}

export interface Execution {
  /**
   * レスポンス後に完了させる処理を登録します。
   * @param work 完了を待つ処理
   * @return なし
   */
  waitUntil(work: Promise<unknown>): void;
}
