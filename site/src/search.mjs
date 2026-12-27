/** Search over what src/pages/search.json.js writes: pages, their sections, error codes and symptoms. */

const plain = (text) => text.toLowerCase().trim()

/** The entries that hold every word of `query`, best first. */
export function find(entries, query, most = 12) {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return entries.filter((entry) => entry.kind === "page").slice(0, most)
  const found = []
  for (const entry of entries) {
    const title = plain(entry.title)
    const rest = plain(`${entry.place} ${entry.text}`)
    let score = 0
    for (const word of words) {
      if (title === word) score += 12
      else if (title.startsWith(word)) score += 7
      else if (title.includes(word)) score += 5
      else if (rest.includes(word)) score += 1
      else score = -Infinity
    }
    if (score > 0) found.push([score + (entry.kind === "page" ? 2 : 0), entry])
  }
  return found
    .toSorted(([a], [b]) => b - a)
    .slice(0, most)
    .map(([, entry]) => entry)
}
