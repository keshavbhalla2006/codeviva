"""Step 1 of the grading study.

Reads the questions and the answers you collected, checks them, and writes:
  data/answers_clean.csv     the full table with ids (KEEP PRIVATE: it shows who wrote each answer)
  data/llm_input.jsonl       what the app's grader will be given (next step)
  data/rating_sheet_A.csv    blind sheet for rater A (no scores, no authors, own shuffled order)
  data/rating_sheet_B.csv    blind sheet for rater B (same answers, different order)

Run from the analysis folder:  python src/prepare.py
"""
import json
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PROGRAMS = ROOT / "programs"
SEED = 42
MAX_ANSWER_CHARS = 3000  # same limit as the app
MIN_PER_QUESTION = 4
MIN_TOTAL = 60


def fail(message):
    print(f"ERROR: {message}")
    sys.exit(1)


questions = pd.read_csv(DATA / "questions.csv")
answers = pd.read_csv(DATA / "answers.csv")

missing = {"question_id", "author", "answer"} - set(answers.columns)
if missing:
    fail(f"answers.csv is missing the columns: {sorted(missing)}")

# --- cleaning and checks -------------------------------------------------------------------
before = len(answers)
answers["answer"] = answers["answer"].astype("string").str.strip()
answers = answers.dropna(subset=["answer"])
answers = answers[answers["answer"] != ""]
dropped_blank = before - len(answers)

unknown = set(answers["question_id"]) - set(questions["question_id"])
if unknown:
    fail(f"answers.csv uses question ids that do not exist in questions.csv: {sorted(unknown)}")

too_long = answers[answers["answer"].str.len() > MAX_ANSWER_CHARS]
if len(too_long):
    fail(f"{len(too_long)} answers are longer than {MAX_ANSWER_CHARS} characters (rows {list(too_long.index + 2)})")

before = len(answers)
answers = answers.drop_duplicates(subset=["question_id", "answer"])
dropped_duplicates = before - len(answers)

print(f"Read {before + dropped_blank} rows. Dropped {dropped_blank} blank and {dropped_duplicates} duplicate answers.")

# --- shuffle, then give ids, so the id order reveals nothing about who wrote what ----------
answers = answers.sample(frac=1, random_state=SEED).reset_index(drop=True)
answers["answer_id"] = answers.index + 1
df = answers.merge(questions, on="question_id", how="left")
df["code"] = df["program"].map(lambda name: (PROGRAMS / f"{name}.java").read_text(encoding="utf-8"))

# --- summary: how balanced is the data? ----------------------------------------------------
print(f"\nTotal answers: {len(df)}")
print("\nAnswers per question:")
per_question = df.groupby("question_id").size().reindex(questions["question_id"], fill_value=0)
print(per_question.to_string())
print("\nAnswers per author:")
print(df["author"].value_counts().to_string())

thin = per_question[per_question < MIN_PER_QUESTION]
if len(thin):
    print(f"\nWARNING: these questions have fewer than {MIN_PER_QUESTION} answers: {dict(thin)}")
if len(df) < MIN_TOTAL:
    print(f"WARNING: only {len(df)} answers. Aim for at least {MIN_TOTAL}; with fewer, the statistics are too shaky to trust.")

# --- write the files -----------------------------------------------------------------------
df.drop(columns=["code"]).to_csv(DATA / "answers_clean.csv", index=False)

with open(DATA / "llm_input.jsonl", "w", encoding="utf-8") as f:
    for row in df.itertuples():
        record = {
            "answer_id": int(row.answer_id),
            "program": row.program,
            "topic": row.topic,
            "question": row.question,
            "answer": row.answer,
            "code": row.code,
        }
        f.write(json.dumps(record, ensure_ascii=False) + "\n")

for label, offset in (("A", 1), ("B", 2)):
    sheet = df[["answer_id", "program", "question", "answer"]].sample(frac=1, random_state=SEED + offset)
    sheet["human_class"] = ""  # 0 = weak, 1 = partial, 2 = strong
    sheet["note"] = ""
    sheet.to_csv(DATA / f"rating_sheet_{label}.csv", index=False)

print("\nWrote answers_clean.csv, llm_input.jsonl, rating_sheet_A.csv and rating_sheet_B.csv in the data folder.")