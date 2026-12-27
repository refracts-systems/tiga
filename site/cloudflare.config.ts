// solid-tiga.xyz: the files in ./dist and no code, so every request is free.
// `cf deploy ./dist` reads this. public/_headers has the cache rules, and the
// build writes dist/_redirects from `moved` in src/library.mjs.
export default {
  worker: {
    name: "solid-tiga-docs",
    compatibilityDate: "2026-11-15",
    assets: { notFoundHandling: "404-page" },
    // www is not here: a redirect rule of the zone sends it to the bare domain.
    domains: ["solid-tiga.xyz"],
    // A second address, to look at a deploy apart from the domain. Search
    // engines leave it out: see public/_headers.
    workersDev: true,
    previewUrls: false,
  },
}
