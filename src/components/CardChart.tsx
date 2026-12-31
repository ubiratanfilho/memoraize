import { type ReactNode } from "react";
import type { Visual } from "../data";

const accent = "var(--accent)";
const orange = "var(--orange)";
const grid = "var(--line)";
const ticks = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);

// Use a shared plot area so the same data stays legible in review and in the editor.
function axes(xTicks: number[], yTicks: number[]) {
  return (
    <g textAnchor="middle" fill="var(--muted)">
      {xTicks.map((value, i) => {
        const x = 35 + (270 * i) / (xTicks.length - 1);
        return (
          <g key={i}>
            <line x1={x} y1={12} x2={x} y2={157} stroke={grid} />
            <text x={x} y={175}>
              {value}
            </text>
          </g>
        );
      })}
      {yTicks.map((value, i) => {
        const y = 157 - (145 * i) / (yTicks.length - 1);
        return (
          <g key={i}>
            <line x1={35} y1={y} x2={305} y2={y} stroke={grid} />
            <text x={27} y={y + 4} textAnchor="end">
              {value}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export function CardChart({
  visual,
  revealed = false,
}: {
  visual: Visual;
  revealed?: boolean;
}) {
  const { chart, language } = visual;
  const pt = language === "pt-BR";
  let marks: ReactNode;
  let legend: ReactNode;
  let description: string;
  let foot = "";
  switch (chart.kind) {
    case "regression": {
      const { predicted, observed } = chart;
      const y = (v: number) => 157 - v * 14.5;
      const residual = observed - predicted;
      const signed = residual > 0 ? "+" + residual : String(residual);
      description = pt
        ? "Em x = 4, a reta passa por " +
          predicted +
          " e o ponto observado está em " +
          observed +
          "."
        : "At x = 4, the line passes through " +
          predicted +
          " and the observation is at " +
          observed +
          ".";
      if (revealed) {
        description += pt
          ? ` O resíduo é ${signed}.`
          : ` The residual is ${signed}.`;
      }
      legend = (
        <>
          <span>
            <i />
            {pt ? "Previsão" : "Prediction"}
          </span>
          <span>
            <i className="point" />
            {pt ? "Observação" : "Observation"}
          </span>
        </>
      );
      marks = (
        <>
          {axes(ticks(8), ticks(10))}
          <line
            x1="35"
            y1={y(predicted - 2)}
            x2="305"
            y2={y(predicted + 2)}
            stroke={accent}
            strokeWidth="2.6"
          />
          {revealed && (
            <>
              <line
                x1="35"
                y1={y(predicted)}
                x2="170"
                y2={y(predicted)}
                stroke={accent}
                strokeDasharray="4 3"
              />
              <line
                x1="170"
                y1={y(predicted)}
                x2="170"
                y2={y(observed)}
                stroke={orange}
                strokeWidth="3"
              />
              <circle
                cx="170"
                cy={y(predicted)}
                r={observed === predicted ? 9 : 3.5}
                fill={accent}
              />
              <g transform={`translate(198 ${y((predicted + observed) / 2)})`}>
                <rect
                  x="-17"
                  y="-11"
                  width="34"
                  height="22"
                  rx="6"
                  fill={orange}
                />
                <text
                  y="4"
                  textAnchor="middle"
                  fontWeight="650"
                  fill="var(--on-accent)"
                >
                  {signed}
                </text>
              </g>
            </>
          )}
          <circle
            cx="170"
            cy={y(observed)}
            r="5.5"
            fill={orange}
            stroke="var(--surface)"
            strokeWidth="1.7"
          />
        </>
      );
      break;
    }
    case "histogram": {
      const peak = Math.max(...chart.counts);
      const step = Math.ceil(peak / 4);
      legend = pt ? "Frequência" : "Frequency";
      description = chart.counts
        .map((n, i) => "[" + i + ", " + (i + 1) + ") = " + n)
        .join(". ");
      marks = (
        <>
          {axes(
            ticks(5),
            ticks(4).map((i) => i * step),
          )}
          {chart.counts.map((count, i) => {
            const height = (count * 145) / (4 * step);
            return (
              <g key={i}>
                <rect
                  x={35 + i * 54}
                  y={157 - height}
                  width="54"
                  height={height}
                  fill={revealed && count === peak ? orange : accent}
                  stroke="var(--surface)"
                />
                <text
                  x={62 + i * 54}
                  y={height > 20 ? 157 - height + 15 : 150 - height}
                  fill={height > 20 ? "var(--on-accent)" : accent}
                  textAnchor="middle"
                >
                  {count}
                </text>
              </g>
            );
          })}
        </>
      );
      break;
    }
    case "boxplot": {
      legend = pt ? "Distribuições por grupo" : "Distributions by group";
      description =
        (pt
          ? "Bigode, Q1, mediana, Q3, bigode. "
          : "Whisker, Q1, median, Q3, whisker. ") +
        "A = " +
        chart.a.join(", ") +
        ". B = " +
        chart.b.join(", ") +
        ".";
      const x = (value: number) => 35 + value * 27;
      marks = (
        <>
          {axes(ticks(10), [])}
          {[chart.a, chart.b].map(([low, q1, median, q3, high], i) => {
            const color = i === 0 ? accent : orange;
            return (
              <g
                key={i}
                transform={"translate(0 " + (48 + 72 * i) + ")"}
                stroke={color}
                strokeWidth="2"
              >
                <text x="10" y="4" fill={color} stroke="none" fontWeight="700">
                  {i === 0 ? "A" : "B"}
                </text>
                <path
                  d={
                    "M" +
                    x(low) +
                    " -10v20 M" +
                    x(low) +
                    " 0H" +
                    x(q1) +
                    " M" +
                    x(q3) +
                    " 0H" +
                    x(high) +
                    " M" +
                    x(high) +
                    " -10v20"
                  }
                />
                <rect
                  x={x(q1)}
                  y={-17}
                  width={x(q3) - x(q1)}
                  height="34"
                  fill={color}
                  fillOpacity=".13"
                />
                <line
                  x1={x(median)}
                  y1={-17}
                  x2={x(median)}
                  y2={17}
                  strokeWidth="3"
                />
              </g>
            );
          })}
        </>
      );
      break;
    }
    case "normal": {
      const cutoff = chart.tail === "both" ? 1.95996 : 1.64485;
      const x = (z: number) => 170 + z * 45;
      const y = (z: number) => 157 - 137 * Math.exp((-z * z) / 2);
      const curve = (from: number, to: number) =>
        ticks(96)
          .map((i) => {
            const z = from + ((to - from) * i) / 96;
            return x(z) + "," + y(z);
          })
          .join(" ");
      const tails =
        chart.tail === "both" ? [-1, 1] : [chart.tail === "left" ? -1 : 1];
      legend = pt ? "Normal padrão · α = 5%" : "Standard normal · α = 5%";
      description = pt
        ? "Normal padrão com destaque para Z " +
          (tails.length === 2
            ? "abaixo de −1,96 e acima de 1,96"
            : tails[0] === 1
              ? "acima de 1,645"
              : "abaixo de −1,645")
        : "Standard normal shaded for Z " +
          (tails.length === 2
            ? "below −1.96 and above 1.96"
            : tails[0] === 1
              ? "above 1.645"
              : "below −1.645");
      marks = (
        <>
          {axes(
            ticks(6).map((i) => i - 3),
            [],
          )}
          <line x1="35" y1="157" x2="305" y2="157" stroke="var(--muted)" />
          <polygon
            points={"35,157 " + curve(-3, 3) + " 305,157"}
            fill={accent}
            fillOpacity=".08"
          />
          {tails.map((sign) => (
            <g key={sign}>
              <polygon
                points={
                  x(sign * cutoff) +
                  ",157 " +
                  curve(sign * cutoff, sign * 3) +
                  " " +
                  x(sign * 3) +
                  ",157"
                }
                fill={orange}
              />
              <line
                x1={x(sign * cutoff)}
                x2={x(sign * cutoff)}
                y1={157}
                y2={y(cutoff) - 16}
                stroke={orange}
                strokeWidth="1.6"
                strokeDasharray="4 2"
              />
            </g>
          ))}
          <polyline
            points={curve(-3, 3)}
            stroke={accent}
            fill="none"
            strokeWidth="2.5"
          />
        </>
      );
      break;
    }
    case "roc": {
      const rates = [0, 25, 50, 75, 100];
      const x = (i: number) => 35 + 67.5 * i;
      const y = (v: number) => 157 - 1.45 * v;
      legend = (
        <>
          <span>
            <i />A
          </span>
          <span>
            <i className="dashed" />B
          </span>
          {pt ? "Sensibilidade (%)" : "Sensitivity (%)"}
        </>
      );
      foot = pt ? "Taxa de falsos positivos (%)" : "False positive rate (%)";
      description =
        foot +
        " 25, 50, 75. " +
        (pt ? "Sensibilidade" : "Sensitivity") +
        " A = " +
        chart.a.join(", ") +
        ". B = " +
        chart.b.join(", ") +
        ".";
      marks = (
        <>
          {axes(rates, rates)}
          {[chart.a, chart.b].map((data, i) => {
            const color = i === 0 ? accent : orange;
            return (
              <g key={i}>
                <polyline
                  points={[0, ...data, 100]
                    .map((v, j) => x(j) + "," + y(v))
                    .join(" ")}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.6"
                  strokeDasharray={i ? "6 3" : undefined}
                />
                {data.map((v, j) =>
                  i ? (
                    <rect
                      key={j}
                      fill={color}
                      x={x(j + 1) - 3.5}
                      y={y(v) - 3.5}
                      width="7"
                      height="7"
                    />
                  ) : (
                    <circle
                      key={j}
                      fill={color}
                      cx={x(j + 1)}
                      cy={y(v)}
                      r="3.5"
                    />
                  ),
                )}
              </g>
            );
          })}
        </>
      );
      break;
    }
  }
  return (
    <figure className="card-chart" lang={language}>
      <figcaption>{legend}</figcaption>
      <svg viewBox="0 0 320 183" role="img" aria-label={description}>
        {marks}
      </svg>
      {foot && <small>{foot}</small>}
    </figure>
  );
}
