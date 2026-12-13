import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packageRelease, verifyTag } from "../scripts/release.ts";

const project = fileURLToPath(new URL("..", import.meta.url));

/**
 * 配布処理を隔離して検証するためのプロジェクトを用意します。
 * @return 一時プロジェクトのパス
 */
function projectCopy(): string {
  const root = mkdtempSync(join(tmpdir(), "stillcast-release-"));
  for (const file of ["package.json", "pnpm-lock.yaml", "wrangler.jsonc", "pnpm-workspace.yaml", ".node-version", "mise.toml", "vendor"]) cpSync(join(project, file), join(root, file), { recursive: true });
  return root;
}

test("release requires an exact semantic tag and matching manifest version", () => {
  const root = projectCopy();
  try {
    assert.equal(verifyTag(root, "v0.1.0"), "0.1.0");
    for (const tag of ["0.1.0", "v00.1.0", "v0.1.0-beta", "v0.1.1"]) assert.throws(() => verifyTag(root, tag));
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")); manifest.version = "0.1.1";
    writeFileSync(join(root, "package.json"), JSON.stringify(manifest)); assert.throws(() => verifyTag(root, "v0.1.0"));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

for (const variant of ["normal", "comments", "trailing comma", "invalid"]) {
  test(`release packages assets, pinned dependencies and ${variant} JSONC correctly`, () => {
    const root = projectCopy(), stage = join(root, "stage");
    try {
      mkdirSync(join(root, "dist", "worker"), { recursive: true });
      writeFileSync(join(root, "dist", "worker", "index.js"), "export default {};\n");
      const binary = new Uint8Array([0,97,115,109,1,0,0,0]); writeFileSync(join(root, "dist", "worker", "decoder.wasm"), binary);
      let config = readFileSync(join(root, "wrangler.jsonc"), "utf8");
      if (variant === "comments") config = config.replace('"name": "stillcast",', '"name": "stillcast", // inline').replace('"vars":', '/* block */ "vars":');
      if (variant === "trailing comma") config = config.replace('"ALLOWED_IMAGE_HOSTS": ""', '"ALLOWED_IMAGE_HOSTS": "",');
      if (variant === "invalid") config += " invalid";
      writeFileSync(join(root, "wrangler.jsonc"), config);
      if (variant === "invalid") { assert.throws(() => packageRelease(root, stage, "v0.1.0"), /Invalid wrangler.jsonc/); assert.equal(existsSync(stage), false); return; }
      packageRelease(root, stage, "v0.1.0");
      const output = JSON.parse(readFileSync(join(stage, "package.json"), "utf8")), original = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
      assert.deepEqual(output.dependencies, original.dependencies); assert.deepEqual(output.devDependencies, original.devDependencies);
      assert.deepEqual(output.scripts, { deploy: "wrangler deploy" });
      assert.equal(readFileSync(join(stage, "mise.toml"), "utf8"), readFileSync(join(root, "mise.toml"), "utf8"));
      assert.equal(readFileSync(join(stage, "pnpm-workspace.yaml"), "utf8"), readFileSync(join(root, "pnpm-workspace.yaml"), "utf8"));
      const settings = JSON.parse(readFileSync(join(stage, "wrangler.jsonc"), "utf8"));
      assert.equal(settings.main, "worker/index.js"); assert.equal(settings.build, undefined);
      assert.deepEqual(new Uint8Array(readFileSync(join(stage, "worker", "decoder.wasm"))), binary);
      assert.equal(readFileSync(join(stage, "pnpm-lock.yaml"), "utf8"), readFileSync(join(root, "pnpm-lock.yaml"), "utf8"));
      assert.ok(existsSync(join(stage, "licenses", "jpeg-js", "NOTICE"))); assert.ok(existsSync(join(stage, "licenses", "jsquash-webp", "COPYING")));
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
}

test("release rejects missing build output", () => {
  const root = projectCopy();
  try { assert.throws(() => packageRelease(root, join(root, "stage"), "v0.1.0"), /Build the Worker/); }
  finally { rmSync(root, { recursive: true, force: true }); }
});


test("mise versions match pnpm metadata and the Cloudflare Node version bridge", () => {
  const tools = readFileSync(join(project, "mise.toml"), "utf8");
  const node = /^node\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"\s*$/m.exec(tools)?.[1];
  const pnpm = /^pnpm\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"\s*$/m.exec(tools)?.[1];
  const manifest = JSON.parse(readFileSync(join(project, "package.json"), "utf8"));
  assert.ok(node); assert.ok(pnpm);
  assert.equal(manifest.engines.node, node); assert.equal(manifest.engines.pnpm, pnpm);
  assert.equal(manifest.packageManager, `pnpm@${pnpm}`);
  assert.equal(readFileSync(join(project, ".node-version"), "utf8").trim(), node);
});
