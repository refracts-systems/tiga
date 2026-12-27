import { index } from "../markdown.mjs"

/** The page for coding agents: the repository's own llms.txt, and a list of the pages here. */
export function GET() {
  return new Response(index(), { headers: { "content-type": "text/plain; charset=utf-8" } })
}
