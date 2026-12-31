// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import ChatReply from "./ChatReply";

function render(text: string, streaming = false) {
  const html = renderToStaticMarkup(
    <ChatReply text={text} streaming={streaming} />,
  );
  return new DOMParser().parseFromString(html, "text/html").body;
}

test("formats Markdown and inline and display math without interpreting code as TeX", () => {
  const body = render(
    [
      "**Recall** and *precision*",
      "",
      "1. Use \\(x_1 + x_2\\) or $y$.",
      "2. Keep `\\(\\alpha\\)` as code.",
      "",
      "\\[",
      "\\frac{80}{100} = 80\\%",
      "\\]",
      "",
      "$$z^2$$",
      "",
      "| Cases | Alerts |",
      "| --- | --- |",
      "| 100 | 200 |",
    ].join("\n"),
  );
  expect(body.querySelector("strong")?.textContent).toBe("Recall");
  expect(body.querySelector("em")?.textContent).toBe("precision");
  expect(body.querySelectorAll("ol li")).toHaveLength(2);
  expect(body.querySelector("code")?.textContent).toBe("\\(\\alpha\\)");
  expect(body.querySelectorAll(".card-math.display math")).toHaveLength(2);
  expect(
    [...body.querySelectorAll("annotation")].map((a) => a.textContent),
  ).toEqual(["x_1 + x_2", "y", "\\frac{80}{100} = 80\\%", "z^2"]);
  expect(body.querySelectorAll("table td")).toHaveLength(2);
});

test("renders unfinished emphasis and waits for the rest of a formula", () => {
  expect(render("Use **reca", true).querySelector("strong")?.textContent).toBe(
    "reca",
  );
  for (const open of ["\\(", "\\[", "$$"]) {
    const partial = render("Use " + open + "\\frac{80}{1", true);
    expect(partial.textContent?.trim()).toBe("Use");
  }
  const formula = "\\[\\frac{80}{100}\\]";
  expect(render(formula, true).querySelector("math mfrac")).not.toBeNull();
  expect(render("\\(\\frac{1\\)").textContent?.trim()).toBe("\\(\\frac{1\\)");
});

test("model content cannot embed HTML, remote images or active links", () => {
  const text = [
    "<img src=x onerror=alert(1)> <script>bad()</script>",
    "![<img src=x>](https://example.org/track)",
    "[text](https://example.org) [link](javascript:alert(1))",
    "\\(\\href{https://example.org}{x}\\)",
    "\\(\\notacommand{<img src=x>}\\)",
  ].join("\n");
  for (const streaming of [true, false]) {
    const body = render(text, streaming);
    expect(body.querySelector("img, script, a, [onerror]")).toBeNull();
    expect(body.textContent).toContain("<img src=x");
  }
});
