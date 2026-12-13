import { build } from "esbuild";

await build({ entryPoints: ["src/ui/client.ts"], outfile: ".generated/client.js.txt", bundle: true,
  platform: "browser", format: "iife", target: "es2023", minify: true });
