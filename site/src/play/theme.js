import { HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import { EditorView } from "@codemirror/view"
import { tags } from "@lezer/highlight"
import { blueHour } from "../nord.mjs"

// The same Nord as the code blocks of the site.
const c = (hex) => blueHour[hex]

export const theme = [
  EditorView.theme(
    {
      "&": { color: c("#d8dee9"), backgroundColor: c("#2e3440"), height: "100%", fontSize: "14px" },
      ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.65" },
      ".cm-content": { caretColor: "#fff", padding: "14px 0" },
      ".cm-cursor": { borderLeftColor: "#fff" },
      ".cm-gutters": { color: "#8a9fba", backgroundColor: "transparent", border: "none" },
      ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "#ffffff0a" },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
        backgroundColor: "#3f628c !important",
      },
      ".cm-matchingBracket": { backgroundColor: "#ffffff24", color: "inherit" },
      ".cm-tooltip": { backgroundColor: "#fff", color: "#102f47", border: "1px solid #abc9d9" },
    },
    { dark: true },
  ),
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: [tags.keyword, tags.operator, tags.tagName], color: c("#81a1c1") },
      { tag: [tags.string, tags.special(tags.string)], color: c("#a3be8c") },
      { tag: [tags.number, tags.bool, tags.null], color: c("#b48ead") },
      { tag: tags.comment, color: c("#616e88") },
      { tag: [tags.function(tags.variableName), tags.propertyName], color: c("#88c0d0") },
      { tag: [tags.className, tags.typeName, tags.attributeName], color: c("#8fbcbb") },
      { tag: [tags.punctuation, tags.bracket, tags.angleBracket], color: c("#eceff4") },
    ]),
  ),
]
