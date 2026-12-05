"""FakeChat replies for the research agent, audio scripts and study sets: deterministic JSON and
text built from the prompt's numbered passages, so tests exercise the real parsing and wiring."""

import json
import re

_SOURCE = re.compile(r'<source id="(\d+)"[^>]*>\n(.*?)\n</source>', re.DOTALL)


def _sentences(prompt: str) -> list[tuple[int, str]]:
    out = []
    for marker, body in _SOURCE.findall(prompt):
        for s in re.split(r"(?<=[.!?])\s+", body):
            s = " ".join(s.split())
            if len(s) > 15:
                out.append((int(marker), s))
    return out


def _goal(prompt: str) -> str:
    m = re.search(r"Goal: (.+)", prompt)
    return m.group(1).strip() if m else "the topic"


def fake_studio(system: str, prompt: str) -> str | None:
    if "You plan research" in system:
        goal = _goal(prompt)
        tool = "sources" if "Web search is off" in system else "web"
        return json.dumps(
            {
                "queries": [{"query": goal, "tool": "sources"}, {"query": f"{goal} latest", "tool": tool}],
                "outline": ["Background", "Findings"],
            }
        )
    if "You take research notes" in system:
        found = _sentences(prompt)[:4]
        return "\n".join(f"- {s} [{m}]" for m, s in found) if found else "Nothing relevant."
    if "You write a research report" in system:
        goal = _goal(prompt)
        first: dict[int, str] = {}
        for marker, sentence in _sentences(prompt):
            first.setdefault(marker, sentence)
        found = list(first.items())[:6]
        body = " ".join(f"{s} [{m}]" for m, s in found) or "No evidence was found."
        return f"# Report: {goal[:60]}\n\nA short summary of what the sources say.\n\n## Findings\n\n{body}\n"
    if "You review a draft research report" in system:
        return json.dumps({"verdict": "ok", "issues": [], "queries": []})
    if "script of a short podcast" in system:
        found = _sentences(prompt)[:6] or [(1, "There isn't much to say.")]
        lines = [{"speaker": "A", "text": "Welcome to the show. Today we look at your sources."}]
        for i, (_, s) in enumerate(found):
            lines.append({"speaker": "B" if i % 2 == 0 else "A", "text": s})
        lines.append({"speaker": "B", "text": "That's the takeaway. Thanks for listening."})
        return json.dumps({"title": "Your sources, in brief", "lines": lines})
    if "You make study flashcards" in system:
        count = int(m.group(1)) if (m := re.search(r"Write (\d+) cards", system)) else 5
        found = _sentences(prompt)[:count]
        items = [{"front": f"What does passage {mk} say?", "back": s, "source": mk} for mk, s in found]
        return json.dumps({"title": "Flashcards", "items": items})
    if "multiple-choice quiz" in system:
        count = int(m.group(1)) if (m := re.search(r"Write (\d+) questions", system)) else 5
        found = _sentences(prompt)[:count]
        items = [
            {
                "question": f"Which statement matches passage {mk}?",
                "options": [s[:120], "None of these", "The opposite is true", "It isn't covered"],
                "answer": 0,
                "explanation": "The passage says so.",
                "source": mk,
            }
            for mk, s in found
        ]
        return json.dumps({"title": "Quiz", "items": items})
    return None
