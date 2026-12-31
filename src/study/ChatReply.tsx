import { memo } from "react";
import MarkdownIt from "markdown-it";
import remend from "remend";
import { delimitedMath, typeset } from "../components/MathText";

// Treat provider output as untrusted. Keep labels without loading external resources.
const markdown = new MarkdownIt({ html: false });
markdown.renderer.rules.link_open = markdown.renderer.rules.link_close = () =>
  "";
markdown.renderer.rules.image = (tokens, index) =>
  markdown.utils.escapeHtml(tokens[index].content);

// Parse math before Markdown consumes backslashes or emphasis inside a formula.
// Code spans and fences are already separate tokens.
const mathAt = new RegExp(delimitedMath.source, "suy");
markdown.inline.ruler.before("escape", "math", (state, silent) => {
  mathAt.lastIndex = state.pos;
  const match = mathAt.exec(state.src);
  if (!match) {
    if (
      state.env.streaming &&
      /^(?:\\[([]|\$\$)/.test(state.src.slice(state.pos))
    ) {
      // Wait for the closing delimiter instead of flashing half a TeX command.
      state.pos = state.posMax;
      return true;
    }
    return false;
  }
  if (!silent) {
    const math = typeset(match);
    if (math) {
      state.push("html_inline", "", 0).content =
        '<span class="' + math.className + '">' + math.html + "</span>";
    } else {
      state.push("text", "", 0).content = match[0];
    }
  }
  state.pos += match[0].length;
  return true;
});

export default memo(function ChatReply({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  const source = streaming
    ? remend(text, { pendingInlineMarkers: true, links: false, katex: false })
    : text;
  return (
    <div
      role="group"
      aria-label="AI"
      className="chat-reply"
      dangerouslySetInnerHTML={{
        __html: markdown.render(source, { streaming }),
      }}
    />
  );
});
