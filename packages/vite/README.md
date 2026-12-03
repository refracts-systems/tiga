# @solid-tiga/vite

A Vite plugin that compiles Solid 2 JSX so one file can hold DOM tags and
[Tiga](https://github.com/refracts-systems/tiga) (three.js) tags. It wraps `@solidjs/vite-plugin`
with `generate: "dynamic"`: HTML, SVG and MathML tags go to `@solidjs/web`, every other tag to
`solid-tiga`.

```sh
npm install -D @solid-tiga/vite@next @solidjs/vite-plugin vite
```

```ts
// vite.config.ts
import { tiga } from "@solid-tiga/vite"
import { defineConfig } from "vite"

export default defineConfig({ plugins: [tiga()] })
```

- `tigaTags: ["line"]` compiles a clashing tag (`audio`, `line`, `path`, `source`) for Tiga.
- `domTags: ["my-widget"]` compiles a custom element for the DOM.
- `dom: false` compiles everything for Tiga (NativeScript).
- Client builds only: `ssr` and `start` throw `TIGA_E006`.

A DOM tag directly inside a Tiga tag is a compile error. MIT licensed.
