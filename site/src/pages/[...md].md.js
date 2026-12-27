import { markdownOf, pages } from "../library.mjs"
import { markdown } from "../markdown.mjs"

/** Each page as Markdown, at its own address plus index.md. */
export function getStaticPaths() {
  return pages.map((page) => ({
    params: { md: markdownOf(page.href).slice(1, -".md".length) },
    props: { page },
  }))
}

export function GET({ props }) {
  return new Response(markdown(props.page), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  })
}
