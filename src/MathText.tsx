import { memo, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

// Keep currency prefixes and unpaired dollar signs in the surrounding text.
const delimitedMath =
  /(?<!\\)(?:\\\((.*?)\\\)|\\\[(.*?)\\\]|\$\$(.*?)\$\$)|(?<![\p{L}\d\\$])\$(?![\s$])((?:\\[^\r\n]|[^\\$\r\n])+?)(?<!\s)\$(?![\d$])/gsu;

export const MathText = memo(function MathText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(delimitedMath)) {
    const [literal, inline, bracket, block, dollar] = match;
    const index = match.index;
    const formula = (inline ?? bracket ?? block ?? dollar).trim();
    const displayMode = bracket !== undefined || block !== undefined;
    parts.push(text.slice(start, index));
    start = index + literal.length;
    if (!formula) {
      parts.push(literal);
      continue;
    }
    try {
      const html = katex.renderToString(formula, {
        displayMode,
        trust: false,
        maxSize: 20,
      });
      parts.push(
        <span
          key={index}
          className={displayMode ? "card-math display" : "card-math"}
          dangerouslySetInnerHTML={{ __html: html }}
        />,
      );
    } catch {
      // Preserve the original text when the formula cannot be rendered.
      parts.push(literal);
    }
  }
  parts.push(text.slice(start));
  return <>{parts}</>;
});
