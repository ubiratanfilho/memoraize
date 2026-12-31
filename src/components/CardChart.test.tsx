import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CardChart } from "./CardChart";
import type { Chart } from "../data";

const examples: Chart[] = [
  { kind: "regression", predicted: 6, observed: 9 },
  { kind: "histogram", counts: [0, 6, 10, 8, 3] },
  { kind: "boxplot", a: [1, 2, 4, 6, 8], b: [0, 2, 5, 8, 10] },
  { kind: "normal", tail: "both" },
  { kind: "roc", a: [35, 50, 75], b: [60, 75, 90] },
];

test.each(examples)(
  "renders a labelled $kind chart with no external assets",
  (chart) => {
    for (const language of ["pt-BR", "en-US"] as const) {
      const html = renderToStaticMarkup(
        <CardChart visual={{ chart, language, side: "question" }} />,
      );
      expect(html).toMatch(/role="img" aria-label="[^"]+"/);
      expect(html).not.toMatch(/NaN|Infinity|href=|<image|<script/);
      expect(html).toContain('viewBox="0 0 320 183"');
    }
  },
);

test.each([
  { observed: 9, signed: "+3" },
  { observed: 2, signed: "-4" },
  { observed: 6, signed: "0" },
])(
  "only reveals the signed residual $signed after answering",
  ({ observed, signed }) => {
    const visual = {
      chart: { kind: "regression", predicted: 6, observed },
      language: "pt-BR",
      side: "question",
    } as const;
    const before = renderToStaticMarkup(<CardChart visual={visual} />);
    const after = renderToStaticMarkup(<CardChart visual={visual} revealed />);
    expect(before).not.toContain("stroke-dasharray");
    expect(after).toContain("stroke-dasharray");
    expect(before).toContain("a reta passa por 6");
    expect(before).toContain("observado está em " + observed);
    expect(before).not.toContain("O resíduo é");
    expect(after).toContain("O resíduo é " + signed);
    expect(after).toContain(`>${signed}</text>`);
  },
);
