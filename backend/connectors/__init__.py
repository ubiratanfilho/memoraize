"""Study material shared by the importers."""

from dataclasses import dataclass, field


@dataclass
class Page:
    title: str
    passages: list[dict]
    url: str
    children: list[dict] = field(default_factory=list)


def text_passages(text: str, prefix: str = "p"):
    return [
        {"id": f"{prefix}{number}", "text": line.strip()}
        for number, line in enumerate(text.splitlines(), 1)
        if line.strip()
    ]


def display_excerpt(reference: str | None, text: str | None) -> str | None:
    # Stored passages and excerpts must match exactly for revisions and citations.
    if text and reference and reference.startswith("img"):
        return text.replace("Imagem ", "Image ", 1)
    if text and reference and reference.startswith("pdf:"):
        return f"Page {reference.split(':')[1]} · {text}"
    return text
