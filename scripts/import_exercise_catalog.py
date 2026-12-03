"""Import every named entry from FitSpark's supplied exercise appendix.

Usage: python scripts/import_exercise_catalog.py input.pdf output.json
Requires pypdf. Catalog fields that the PDF does not supply remain explicitly
unreviewed instead of being invented.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

from pypdf import PdfReader


def phase_for(section: str, category: str) -> str:
    text = f"{section} {category}".lower()
    if "warm-up" in text or "warm up" in text:
        return "warm-up"
    if "stretch" in text or "cool-down" in text or "cool down" in text:
        return "stretch"
    if "workout" in text or "full-body" in text:
        return "workout"
    return "general"


def import_catalog(source: Path) -> list[dict]:
    reader = PdfReader(str(source))
    entries: list[dict] = []
    category = ""
    section = ""
    subgroup = ""
    for page_index in range(21, min(47, len(reader.pages))):
        lines = (reader.pages[page_index].extract_text() or "").splitlines()
        for raw in lines:
            line = raw.strip()
            if not line or line.startswith("FitSpark") or line.isdigit():
                continue
            chapter = re.match(r"^(\d+)\.\s+(.+)$", line)
            if chapter:
                category = chapter.group(2).strip()
                section = ""
                subgroup = ""
                continue
            heading = re.match(r"^([A-F])\.\s+(.+)$", line)
            if heading:
                section = heading.group(2).strip()
                subgroup = ""
                continue
            if line.startswith("\x7f"):
                name = line.lstrip("\x7f ").strip()
                if not name or name == "Implementation note":
                    continue
                equipment_group = subgroup
                identity = "|".join((name.casefold(), category.casefold(), section.casefold(), subgroup.casefold(), str(page_index + 1), str(len(entries) + 1)))
                stable_id = "ex-" + hashlib.sha1(identity.encode("utf-8")).hexdigest()[:14]
                entries.append({
                    "id": stable_id,
                    "name": name,
                    "category": category or "Uncategorized",
                    "section": section or "Unspecified",
                    "phase": phase_for(section, category),
                    "equipmentGroup": equipment_group or "Not specified in source",
                    "difficulty": None,
                    "durationMinutes": None,
                    "targetMuscles": [],
                    "description": None,
                    "instructions": [],
                    "commonMistakes": [],
                    "safetyNotes": [],
                    "media": None,
                    "detailStatus": "catalog-name-only",
                    "sourcePage": page_index + 1,
                })
                continue
            if line in {"Bodyweight", "Barbell", "Dumbbells", "Machines & Cables", "Weighted", "Weighted Squats", "Squats", "Lunges", "Deadlift & Hinge", "Glutes & Hips", "Quadriceps", "Hamstrings", "Calves", "Calves & Ankles", "Front Delts", "Side Delts", "Rear Delts", "Shoulder Press", "Traps & Shoulder Stability", "Push Exercises", "Pull Exercises", "Arms", "Forearms & Grip", "General warm-ups", "General cool-down stretches"}:
                subgroup = line

    # Each item is retained, including repeats that appear under distinct source sections.
    return entries


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python scripts/import_exercise_catalog.py input.pdf output.json")
    source, output = Path(sys.argv[1]), Path(sys.argv[2])
    entries = import_catalog(source)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Imported {len(entries)} catalog entries to {output}")


if __name__ == "__main__":
    main()
