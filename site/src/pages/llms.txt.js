import { readFileSync } from "node:fs"

/** The page for coding agents is the repository's own llms.txt. */
export function GET() {
  return new Response(readFileSync("../llms.txt", "utf8"), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  })
}
