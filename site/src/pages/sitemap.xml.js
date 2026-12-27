import { brand, pages, site } from "../library.mjs"

export function GET() {
  const urls = ["/", ...pages.map(({ href }) => href), brand.href]
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((href) => `<url><loc>${site}${href}</loc></url>`).join("\n")}
</urlset>
`
  return new Response(text, { headers: { "content-type": "application/xml; charset=utf-8" } })
}
