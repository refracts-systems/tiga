import { everything } from "../markdown.mjs"

export function GET() {
  return new Response(everything(), { headers: { "content-type": "text/plain; charset=utf-8" } })
}
