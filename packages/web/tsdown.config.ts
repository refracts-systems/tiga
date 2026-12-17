import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["src/index.ts", "src/editor.ts"],
  format: "esm",
  platform: "browser",
  fixedExtension: false,
  // isolatedDeclarations is on in tsconfig.json, so declarations come from Oxc, not tsc.
  dts: true,
  publint: true,
})
