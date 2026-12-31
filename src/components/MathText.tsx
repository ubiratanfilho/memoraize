import { memo, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

// Keep currency prefixes and unpaired dollar signs in the surrounding text.
export const delimitedMath =
  /(?<!\\)(?:\\\((.*?)\\\)|\\\[(.*?)\\\]|\$\$(.*?)\$\$)|(?<![\p{L}\d\\$])\$(?![\s$])((?:\\[^\r\n]|[^\\$\r\n])+?)(?<!\s)\$(?![\d$])/gsu;

export function typeset(match: RegExpMatchArray) {
  const [, inline, bracket, block, dollar] = match;
  const formula = (inline ?? bracket ?? block ?? dollar).trim();
  const displayMode = bracket !== undefined || block !== undefined;
  if (!formula) return;
  try {
    return {
      className: displayMode ? "card-math display" : "card-math",
      html: katex.renderToString(formula, {
        displayMode,
        trust: false,
        maxSize: 20,
      }),
    };
  } catch {
    // Preserve the original text when the formula cannot be rendered.
    return;
  }
}

export const MathText = memo(function MathText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(delimitedMath)) {
    const index = match.index;
    const math = typeset(match);
    parts.push(text.slice(start, index));
    start = index + match[0].length;
    parts.push(
      math ? (
        <span
          key={index}
          className={math.className}
          dangerouslySetInnerHTML={{ __html: math.html }}
        />
      ) : (
        match[0]
      ),
    );
  }
  parts.push(text.slice(start));
  return <>{parts}</>;
});
