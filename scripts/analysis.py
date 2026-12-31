#!/usr/bin/env python3
"""List failures missing a development assessment or apply a reviewed JSON batch to the static report."""
import argparse
import json
from datetime import date
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
CAUSES = {"SVG Parser", "SVG Loader", "Style / CSS", "Rendering engine",
          "Unsupported feature", "Reference image", "Test environment"}
SCOPES = ("Existing engine", "Engine extension", "Test or reference", "Needs investigation")
RATINGS = ("relevance", "impact", "effort")


def apply_reviews(failures, reviews, batch, revision):
    if not isinstance(batch, dict) or not batch:
        raise ValueError("Expected an object keyed by suite/test.svg")
    updated = reviews.copy()
    for key, review in batch.items():
        if key not in failures:
            raise ValueError(f"Not a current failure: {key}")
        if not isinstance(review, dict) or set(review) not in ({"cause", "note"}, {"cause", "note", "plan"}):
            raise ValueError(f"Expected cause, note and optional plan for {key}")
        if "plan" in review:
            plan = review["plan"]
            if (not isinstance(plan, dict) or set(plan) != {"scope", "action", *RATINGS}
                    or plan["scope"] not in SCOPES
                    or not isinstance(plan["action"], str) or not plan["action"].strip()
                    or any(plan[k] not in ("Low", "Medium", "High") for k in RATINGS)):
                raise ValueError(f"Invalid development plan for {key}")
        elif "plan" in reviews.get(key, {}):
            raise ValueError(f"Include the existing plan or a replacement for {key}")
        if (not isinstance(review["cause"], str) or review["cause"] not in CAUSES
                or not isinstance(review["note"], str) or not review["note"].strip()):
            raise ValueError(f"Invalid cause or empty note for {key}")
        updated[key] = {**review, "date": date.today().isoformat(), "revision": revision}
    return updated


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", type=Path, help="JSON file containing new or corrected reviews")
    args = parser.parse_args()
    path = DATA / "analysis.json"
    reviews = json.loads(path.read_text())
    failures = {f"{r['suite']}/{r['test']}": r for r in json.loads((DATA / "results.json").read_text())
                if r["status"] == "FAIL"}
    if not args.apply:
        print(json.dumps({k: r for k, r in failures.items() if not reviews.get(k, {}).get("plan")}, indent=2))
        return
    renderer = json.loads((DATA / "summary.json").read_text())["thorvg"]
    revision = renderer["commit"] or renderer["converter_sha256"]
    try:
        updated = apply_reviews(failures, reviews, json.loads(args.apply.read_text()), revision)
    except ValueError as error:
        parser.error(str(error))
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(updated, indent=2, sort_keys=True) + "\n")
    temporary.replace(path)


if __name__ == "__main__":
    main()
