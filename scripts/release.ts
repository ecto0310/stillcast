import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/**
 * JSONファイルを読み込みます。
 * @param root プロジェクトのルート
 * @param file 読み込むファイル名
 * @return 読み取ったJSONの値
 */
function json(root: string, file: string) { return JSON.parse(readFileSync(join(root, file), "utf8")); }

/**
 * リリースタグとpackageのバージョンを照合します。
 * @param root プロジェクトのルート
 * @param tag vX.Y.Z形式のタグ
 * @return タグに対応するバージョン
 */
export function verifyTag(root: string, tag: string): string {
  assert.match(tag, /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, "Tag must be vX.Y.Z");
  const version = tag.slice(1), manifest = json(root, "package.json");
  assert.equal(manifest.version, version, "Release versions must match");
  return version;
}

/**
 * ビルド済みMP4 Workerと設定・固定済み依存・ライセンスを配布用にまとめます。
 * @param root プロジェクトのルート
 * @param destination 未作成の出力ディレクトリ
 * @param tag リリースタグ
 * @return 配布用パッケージの作成完了
 */
export function packageRelease(root: string, destination: string, tag: string): void {
  verifyTag(root, tag);
  const built = join(root, "dist", "worker");
  assert.ok(existsSync(join(built, "index.js")), "Build the Worker before packaging");
  const parsed = ts.parseConfigFileTextToJson("wrangler.jsonc", readFileSync(join(root, "wrangler.jsonc"), "utf8"));
  assert.ok(!parsed.error && parsed.config && !Array.isArray(parsed.config) && typeof parsed.config === "object", "Invalid wrangler.jsonc");
  const config = parsed.config, manifest = json(root, "package.json");
  delete config.build; config.main = "worker/index.js"; manifest.scripts = { deploy: "wrangler deploy" };
  mkdirSync(destination);
  cpSync(built, join(destination, "worker"), { recursive: true });
  writeFileSync(join(destination, "wrangler.jsonc"), JSON.stringify(config, null, 2) + "\n");
  writeFileSync(join(destination, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml", ".node-version", "mise.toml"]) cpSync(join(root, file), join(destination, file));
  for (const [dependency, files] of [["jpeg-js", ["LICENSE", "NOTICE"]], ["jsquash-webp", ["LICENSE", "NOTICE", "COPYING"]]] as const) {
    const target = join(destination, "licenses", dependency); mkdirSync(target, { recursive: true });
    for (const file of files) cpSync(join(root, "vendor", dependency, file), join(target, file));
  }
  writeFileSync(join(destination, "README.md"), `# stillcast ${tag}\n\nmiseでNode.js ${manifest.engines.node}とpnpm ${manifest.engines.pnpm}を用意して実行します。\n\n\`\`\`sh\nmise install\nmise exec -- pnpm install --frozen-lockfile\nmise exec -- pnpm run deploy\n\`\`\`\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const tag = process.env.TAG ?? "";
  if (process.argv[2] === "check") verifyTag(".", tag);
  else if (process.argv[2] === "package") { mkdirSync("release", { recursive: true }); packageRelease(".", "release/stage", tag); }
  else throw new Error("Usage: node scripts/release.ts check|package");
}
