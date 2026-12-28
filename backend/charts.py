"""Numerical chart specifications and reproducible, graded reading exercises."""

from typing import Annotated, Literal

from pydantic import Field, field_validator

from backend.models import Payload

Score = Annotated[int, Field(strict=True, ge=0, le=10)]
Count = Annotated[int, Field(strict=True, ge=0, le=20)]
Percent = Annotated[int, Field(strict=True, ge=0, le=100)]
Summary = Annotated[list[Score], Field(min_length=5, max_length=5)]
Rates = Annotated[list[Percent], Field(min_length=3, max_length=3)]


class Regression(Payload):
    kind: Literal["regression"]
    predicted: int = Field(strict=True, ge=2, le=8)
    observed: Score


class Histogram(Payload):
    kind: Literal["histogram"]
    counts: list[Count] = Field(min_length=5, max_length=5)

    @field_validator("counts")
    @classmethod
    def nonempty(cls, counts):
        if not any(counts):
            raise ValueError("A histogram needs observations")
        return counts


class Boxplot(Payload):
    kind: Literal["boxplot"]
    a: Summary
    b: Summary

    @field_validator("a", "b")
    @classmethod
    def ordered(cls, values):
        if values != sorted(values) or values[1] >= values[3]:
            raise ValueError("Use ordered whiskers and quartiles with positive IQR")
        return values


class Normal(Payload):
    kind: Literal["normal"]
    tail: Literal["left", "right", "both"]


class Roc(Payload):
    kind: Literal["roc"]
    a: Rates
    b: Rates

    @field_validator("a", "b")
    @classmethod
    def monotone(cls, values):
        if values != sorted(values):
            raise ValueError("True positive rates must be nondecreasing")
        return values


Chart = Regression | Histogram | Boxplot | Normal | Roc


class Exercise(Payload):
    exercise: Chart

    @field_validator("exercise")
    @classmethod
    def unambiguous(cls, chart):
        if isinstance(chart, Histogram) and chart.counts.count(max(chart.counts)) > 1:
            raise ValueError("Use a unique modal interval")
        if isinstance(chart, Boxplot) and iqr(chart.a) == iqr(chart.b):
            raise ValueError("Use different box widths")
        if isinstance(chart, Roc) and abs(chart.a[0] - chart.b[0]) < 10:
            raise ValueError("Separate the two true positive rates at 25% FPR")
        return chart


def iqr(values):
    return values[3] - values[1]


def exercise(chart: dict, language: str, turn: int):
    """Compute the exact prompt, solution and plotted data from one source."""
    pt = language == "pt-BR"
    plot = chart.copy()
    kind = plot["kind"]
    if kind == "regression":
        predicted = plot["predicted"]
        observed = plot["observed"] = (plot["observed"] + 4 * turn) % 11
        residual = observed - predicted
        if pt:
            question = "Qual é o resíduo do ponto destacado na regressão?"
            answer = f"O resíduo é o valor observado menos a previsão. {observed} − {predicted} = {residual}."
            criterion = f"Identifica o resíduo como {residual}, com o sinal correto."
        else:
            question = (
                "What is the residual of the highlighted point in the regression?"
            )
            answer = f"Subtract the prediction from the observation. {observed} − {predicted} = {residual}."
            criterion = f"Identifies the signed residual as {residual}."
    elif kind == "histogram":
        counts = plot["counts"]
        offset = turn % len(counts)
        plot["counts"] = counts[offset:] + counts[:offset]
        peak = max(counts)
        start = plot["counts"].index(peak)
        interval = f"[{start}, {start + 1})"
        if pt:
            question = "Qual intervalo do histograma reúne mais observações?"
            answer = f"{interval}, com frequência {peak}."
            criterion = f"Indica a classe {interval}, da barra mais alta."
        else:
            question = "Which histogram interval has the most observations?"
            answer = f"{interval}, with a frequency of {peak}."
            criterion = f"Identifies the bin {interval} with the tallest bar."
    elif kind == "normal":
        tails = ["left", "both", "right"]
        choice = (tails.index(plot["tail"]) + turn) % len(tails)
        plot["tail"] = tails[choice]
        if pt:
            question = (
                "A região de rejeição destacada corresponde a que tipo de teste Z?"
            )
            answer = ["Unilateral à esquerda.", "Bilateral.", "Unilateral à direita."][
                choice
            ]
        else:
            question = "Which type of Z test has the highlighted rejection region?"
            answer = ["Left-tailed.", "Two-tailed.", "Right-tailed."][choice]
        if pt:
            criterion = [
                "Só a cauda esquerda está marcada.",
                "As duas caudas estão marcadas.",
                "Só a cauda direita está marcada.",
            ][choice]
        else:
            criterion = [
                "Only the left tail is shaded.",
                "Both tails are shaded.",
                "Only the right tail is shaded.",
            ][choice]
    else:
        # Change labels without making the answer simply alternate A, B, A, B.
        if turn.bit_count() % 2:
            plot["a"], plot["b"] = plot["b"], plot["a"]
        if turn % 3 == 2 and kind == "boxplot":
            # Reflect both groups. Distances and the correct ranking stay intact.
            for label in ("a", "b"):
                plot[label] = [10 - x for x in reversed(plot[label])]
        a, b = plot["a"], plot["b"]
        if kind == "boxplot":
            a, b = iqr(a), iqr(b)
            question = (
                "Qual grupo tem maior amplitude interquartil?"
                if pt
                else "Which group has the larger interquartile range?"
            )
            detail = f"IQR(A) = {a}, IQR(B) = {b}."
        else:
            a, b = a[0], b[0]
            question = (
                "Com 25% de falsos positivos, qual modelo tem maior sensibilidade?"
                if pt
                else "At a 25% false positive rate, which model has higher sensitivity?"
            )
            detail = f"A = {a}%, B = {b}%."
        winner = "A" if a > b else "B"
        answer = f"{winner}. {detail}"
        if kind == "boxplot":
            criterion = (
                f"Identifica a caixa mais larga ({winner})."
                if pt
                else f"Identifies the wider box ({winner})."
            )
        else:
            criterion = (
                f"Indica a curva mais alta em 25% ({winner})."
                if pt
                else f"Identifies the higher curve at 25% ({winner})."
            )
    return {
        "question": question,
        "answer": answer,
        "criteria": [criterion],
        "visual": {"side": "question", "chart": plot, "language": language},
    }


def prepare_review(db, card):
    """Retry, skip and undo must show the same variant until a rating sticks."""
    visual = card["visual"]
    if not visual or visual["side"] != "question":
        return
    chart, language = visual["chart"], visual["language"]
    original = exercise(chart, language, 0)
    # A learner can customize an exercise. Preserve their exact wording and data.
    if any(card[key] != original[key] for key in ("question", "answer", "criteria")):
        return
    turn = db.execute(
        "SELECT count(*) AS n FROM reviews WHERE card_id=%s AND undone_at IS NULL",
        (card["card_id"],),
    ).fetchone()["n"]
    card.update(exercise(chart, language, turn))
