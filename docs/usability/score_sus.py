"""Score System Usability Scale answers (issue #96; method in sus-session-kit.md).

Input: a CSV with a header row `participant,q1,...,q10`, one row per participant, each answer
1-5 as circled. Prints each participant's score and the mean.

    python docs/usability/score_sus.py responses.csv
"""

import csv
import sys
from statistics import mean

QUESTIONS = [f"q{i}" for i in range(1, 11)]


def sus(answers: list[int]) -> float:
    """0-100: odd statements count (answer - 1), even ones (5 - answer), times 2.5."""
    if len(answers) != 10 or any(a not in range(1, 6) for a in answers):
        raise ValueError(f"need ten answers from 1 to 5, got {answers}")
    return 2.5 * sum(a - 1 if i % 2 == 0 else 5 - a for i, a in enumerate(answers))


def main(path: str) -> None:
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    scores = {}
    for row in rows:
        scores[row["participant"]] = sus([int(row[q]) for q in QUESTIONS])
        print(f"{row['participant']}: {scores[row['participant']]:.1f}")
    if scores:
        avg = mean(scores.values())
        verdict = "above" if avg > 68 else "at" if avg == 68 else "below"
        print(f"Mean SUS: {avg:.1f} ({verdict} the average of 68), n = {len(scores)}")


if __name__ == "__main__":
    main(sys.argv[1])
