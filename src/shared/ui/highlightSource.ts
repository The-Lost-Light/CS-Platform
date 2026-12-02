import type { RootContent } from "hast";
import { common, createLowlight } from "lowlight";

const syntax = createLowlight(common);
syntax.registerAlias({
  javascript: ["mjs", "cjs"],
  typescript: ["mts", "cts"],
  xml: ["svg", "vue"],
  ini: ["editorconfig"],
  bash: ["zsh", "bashrc"],
});

function tokens(language: string, source: string): RootContent[] {
  return syntax.registered(language)
    ? syntax.highlight(language, source).children
    : [{ type: "text", value: source }];
}

export function highlightSource(language: string, source: string): RootContent[] {
  if (!["markdown", "md", "mkdown", "mkd"].includes(language)) return tokens(language, source);

  // Tokenize fenced bodies with their declared language, keeping the delimiters and all newlines.
  const chunks: RootContent[][] = [];
  const fences = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/gm;
  let start = 0;
  for (let open = fences.exec(source); open; open = fences.exec(source)) {
    const delimiter = open[1];
    const endOfHeader = Math.min(fences.lastIndex + 1, source.length);
    chunks.push(tokens("markdown", source.slice(start, open.index)));
    chunks.push(tokens("markdown", source.slice(open.index, endOfHeader)));
    let close = fences.exec(source);
    while (close && !(close[1].startsWith(delimiter) && !close[2].trim()))
      close = fences.exec(source);
    const languageHint = open[2].trim().split(/\s+/, 1)[0].toLowerCase();
    const body = source.slice(endOfHeader, close?.index ?? source.length);
    chunks.push(tokens(languageHint || "plaintext", body));
    if (!close) return chunks.flat();
    chunks.push(tokens("markdown", close[0]));
    start = fences.lastIndex;
  }
  chunks.push(tokens("markdown", source.slice(start)));
  return chunks.flat();
}
