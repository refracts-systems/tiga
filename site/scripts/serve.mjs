import { createReadStream, existsSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { extname, join } from "node:path"

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
}

/** Serves dist/ on a free port. */
export async function serve() {
  const server = createServer((request, response) => {
    let file = join("dist", decodeURIComponent(new URL(request.url, "http://x").pathname))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html")
    if (!existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
    })
    createReadStream(file).pipe(response)
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  return { server, base: `http://127.0.0.1:${server.address().port}` }
}
