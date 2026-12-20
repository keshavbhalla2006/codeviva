"""Shared loader for the Day 2 and Day 3 scripts: answers + human reference labels + LLM scores."""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA, OUT = ROOT / "data", ROOT / "results"
OUT.mkdir(exist_ok=True)
SEED = 42
DEFAULT_STRONG, DEFAULT_PARTIAL = 0.7, 0.4  # the thresholds the app uses


def load_labeled():
    """Returns one row per answer that has a human reference label (gold: 0 weak, 1 partial, 2 strong),
    with the LLM's score and the class it gives at the app's thresholds."""
    answers = pd.read_csv(DATA / "answers_clean.csv")
    a = pd.read_csv(DATA / "rating_sheet_A.csv")[["answer_id", "human_class"]].rename(columns={"human_class": "A"})
    b = pd.read_csv(DATA / "rating_sheet_B.csv")[["answer_id", "human_class"]].rename(columns={"human_class": "B"})
    llm = pd.read_json(DATA / "llm_scores.jsonl", lines=True)[["answer_id", "llm_score"]]
    df = answers.merge(a, on="answer_id").merge(b, on="answer_id").merge(llm, on="answer_id")

    gold = df["A"].where(df["A"] == df["B"])  # raters agree
    resolved_path = DATA / "resolved.csv"
    if resolved_path.exists():  # the rest, as agreed in discussion
        resolved = pd.read_csv(resolved_path).set_index("answer_id")["final_class"]
        gold = gold.fillna(df["answer_id"].map(resolved))
    df["gold"] = gold
    df = df.dropna(subset=["gold"]).reset_index(drop=True)
    df["gold"] = df["gold"].astype(int)
    df["llm_class"] = np.select([df["llm_score"] >= DEFAULT_STRONG, df["llm_score"] >= DEFAULT_PARTIAL], [2, 1], default=0)
    return df