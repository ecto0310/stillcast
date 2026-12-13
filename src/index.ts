export default {
  /**
   * Workerの起動確認用レスポンスを返します。
   * @return 起動確認用のHTTPレスポンス
   */
  fetch(): Response {
    return new Response("stillcast\n");
  },
};
