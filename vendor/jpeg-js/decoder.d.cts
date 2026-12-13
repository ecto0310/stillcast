declare namespace jpeg {
  class Decoder {
    opts: { tolerantDecoding: boolean; maxResolutionInMP: number };
    width: number;
    height: number;
    exifBuffer?: Uint8Array<ArrayBuffer>;
    /**
     * デコーダー内部のメモリ予算を設定します。
     * @param bytes 許可する累積割り当て量
     * @return なし
     */
    static resetMaxMemoryUsage(bytes: number): void;
    /**
     * 出力バッファの割り当てを予算へ計上します。
     * @param bytes 計上するバイト数
     * @return なし
     */
    static requestMemoryAllocation(bytes: number): void;
    /**
     * JPEGのヘッダーと圧縮された成分を読み取ります。
     * @param bytes JPEGデータ
     * @return なし
     */
    parse(bytes: Uint8Array): void;
    /**
     * 指定された出力寸法へ画素を展開します。
     * @param image 出力の寸法と格納先
     * @param rgba RGBAで出力するか
     * @return なし
     */
    copyToImageData(image: { width: number; height: number; data: Uint8Array }, rgba: boolean): void;
  }
}
export = jpeg;
