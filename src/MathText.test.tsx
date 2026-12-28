// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { MathText } from "./MathText";

function renderText(text: string) {
  return new DOMParser().parseFromString(
    renderToStaticMarkup(<MathText text={text} />),
    "text/html",
  ).body;
}

test("typesets the regression estimator and preserves surrounding prose", () => {
  const formula = String.raw`\hat\theta=(\mathbf X^T\mathbf X)^{-1}\mathbf X^T\mathbf y`;
  const body = renderText("Estimador: \\(" + formula + "\\).");
  const math = body.querySelector("math");
  expect(math?.querySelector("annotation")?.textContent).toBe(formula);
  expect(math?.querySelector("mover")).not.toBeNull();
  expect(math?.querySelectorAll("msup")).toHaveLength(3);
  expect(body.querySelectorAll(".katex-html .mathbf")).toHaveLength(4);
  expect(body.firstChild?.textContent).toBe("Estimador: ");
  expect(body.lastChild?.textContent).toBe(".");
});

test("renders inline dollars and both multiline display delimiters", () => {
  const body = renderText(
    "Mean $x$.\n\\[\n\\frac{1}{n}\n\\]\n$$\\begin{matrix}1&2\\\\3&4\\end{matrix}$$",
  );
  expect(body.querySelectorAll("math")).toHaveLength(3);
  expect(body.querySelectorAll(".card-math.display math")).toHaveLength(2);
});

test("preserves plain text, prices, malformed formulas and untrusted markup", () => {
  const text = "<b>Literal</b> R$25 e R$30. Costs $5 and $6. \\(\\frac{1\\)";
  const body = renderText(text);
  expect(body.textContent).toBe(text);
  expect(body.querySelector("b, math")).toBeNull();
  expect(
    renderText("\\(\\href{https://example.org}{x}\\)").querySelector("a"),
  ).toBeNull();
});
