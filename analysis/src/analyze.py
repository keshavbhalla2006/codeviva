"""Step 2 of the grading study: how well does the app's LLM grader agree with human raters?

Needs (all in the data folder): answers_clean.csv, llm_scores.jsonl, and both rating sheets
filled in (human_class: 0 = weak, 1 = partial, 2 = strong).

Run from the analysis folder:  python src/analyze.py
Writes charts and results/summary.md in the results folder.
"""
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import cohen_kappa_score, confusion_matrix
from sklearn.model_selection import StratifiedKFold

ROOT = Path(__file__).resolve().parent.parent
DATA, OUT = ROOT / "data", ROOT / "results"
OUT.mkdir(exist_ok=True)
DEFAULT_STRONG, DEFAULT_PARTIAL = 0.7, 0.4  # the thresholds the app uses
NAMES = {0: "weak", 1: "partial", 2: "strong"}
SEED = 42


def qwk(y_true, y_pred):
    """Quadratic weighted kappa: agreement on an ordered scale, 1 = perfect, 0 = chance."""
    if len(set(y_true)) < 2 and len(set(y_pred)) < 2:
        return float("nan")
    return cohen_kappa_score(y_true, y_pred, weights="quadratic", labels=[0, 1, 2])


def to_class(scores, strong, partial):
    return np.select([scores >= strong, scores >= partial], [2, 1], default=0)


def read_sheet(label):
    sheet = pd.read_csv(DATA / f"rating_sheet_{label}.csv")
    rated = pd.to_numeric(sheet["human_class"], errors="coerce")
    blank = sheet[rated.isna()]
    bad = sheet[rated.notna() & ~rated.isin([0, 1, 2])]
    if len(blank) or len(bad):
        print(f"Rater {label}: {len(blank)} blank rows and {len(bad)} values outside 0/1/2. Fix the sheet and run again.")
        sys.exit(1)
    return sheet[["answer_id"]].assign(**{label: rated.astype(int)})


# --- load and merge -------------------------------------------------------------------------
answers = pd.read_csv(DATA / "answers_clean.csv")
llm = pd.read_json(DATA / "llm_scores.jsonl", lines=True)[["answer_id", "llm_score", "llm_consistency"]]
df = answers.merge(read_sheet("A"), on="answer_id").merge(read_sheet("B"), on="answer_id").merge(llm, on="answer_id", how="left")
if df["llm_score"].isna().any():
    print(f"{df['llm_score'].isna().sum()} answers have no LLM score yet. Run the batch grader again.")
    sys.exit(1)

# --- 1. do the two human raters agree with each other? --------------------------------------
agree = (df["A"] == df["B"]).mean()
kappa_ab = qwk(df["A"], df["B"])
print(f"Rater A vs B: exact agreement {agree:.0%}, quadratic weighted kappa {kappa_ab:.2f}")

disagreements = df[df["A"] != df["B"]][["answer_id", "program", "question", "answer", "A", "B"]].assign(final_class="")
disagreements.to_csv(DATA / "disagreements.csv", index=False)
resolved_path = DATA / "resolved.csv"
gold = df["A"].where(df["A"] == df["B"])  # agreed labels only, unless the raters resolved the rest
if resolved_path.exists():
    resolved = pd.read_csv(resolved_path).set_index("answer_id")["final_class"]
    gold = gold.fillna(df["answer_id"].map(resolved))
df["gold"] = gold
used = df.dropna(subset=["gold"]).copy()
used["gold"] = used["gold"].astype(int)
print(f"{len(disagreements)} disagreements saved to data/disagreements.csv. Using {len(used)} of {len(df)} answers as the human reference.")
if len(disagreements) and not resolved_path.exists():
    print("  Tip: discuss those rows, put the agreed label in data/resolved.csv (columns: answer_id, final_class), run again.")
if len(used) < 30 or used["gold"].nunique() < 3:
    print("Too few labelled answers, or a class is missing. Results would not be meaningful.")
    sys.exit(1)

# --- 2. how well does the LLM grader agree with the humans? ---------------------------------
y = used["gold"].to_numpy()
s = used["llm_score"].to_numpy()
pred = to_class(s, DEFAULT_STRONG, DEFAULT_PARTIAL)
cm = confusion_matrix(y, pred, labels=[0, 1, 2])
accuracy = (pred == y).mean()
within_one = (abs(pred - y) <= 1).mean()
severe = int(((y == 0) & (pred == 2)).sum() + ((y == 2) & (pred == 0)).sum())
kappa_default = qwk(y, pred)
spearman = pd.Series(s).corr(pd.Series(y), method="spearman")
print(f"\nLLM vs human (thresholds {DEFAULT_STRONG}/{DEFAULT_PARTIAL}): accuracy {accuracy:.0%}, kappa {kappa_default:.2f}, "
      f"Spearman {spearman:.2f}, off by two levels: {severe}")
print("Rows = human, columns = LLM (weak, partial, strong):\n", cm)

# --- 3. calibrate the two thresholds ---------------------------------------------------------
strong_grid = np.round(np.arange(0.50, 0.951, 0.05), 2)
partial_grid = np.round(np.arange(0.10, 0.651, 0.05), 2)


def best_thresholds(scores, labels):
    best = None
    for ts in strong_grid:
        for tp in partial_grid:
            if tp >= ts:
                continue
            k = qwk(labels, to_class(scores, ts, tp))
            if np.isnan(k):
                continue
            distance = abs(ts - DEFAULT_STRONG) + abs(tp - DEFAULT_PARTIAL)  # on ties prefer the app's current values
            if best is None or (k, -distance) > (best[0], -best[3]):
                best = (k, ts, tp, distance)
    return best


k_all, ts_all, tp_all, _ = best_thresholds(s, y)
print(f"\nBest thresholds on ALL the data: strong {ts_all}, partial {tp_all} (kappa {k_all:.2f}). This is optimistic: it is tuned on the same answers.")

# Honest check: choose thresholds on some answers, test on the rest
splits = min(5, int(pd.Series(y).value_counts().min()))
cv_pred = np.zeros_like(y)
if splits >= 2:
    for train, test in StratifiedKFold(splits, shuffle=True, random_state=SEED).split(s, y):
        _, ts, tp, _ = best_thresholds(s[train], y[train])
        cv_pred[test] = to_class(s[test], ts, tp)
    kappa_cv = qwk(y, cv_pred)
    print(f"Cross-validated kappa with calibrated thresholds ({splits} folds): {kappa_cv:.2f}  (default thresholds: {kappa_default:.2f})")
else:
    kappa_cv = float("nan")
    print("Not enough answers in the smallest class for cross-validation.")

# --- 4. charts -------------------------------------------------------------------------------
fig, ax = plt.subplots(figsize=(4.8, 4.2))
ax.imshow(cm, cmap="Blues")
ax.set_xticks(range(3), [NAMES[i] for i in range(3)])
ax.set_yticks(range(3), [NAMES[i] for i in range(3)])
ax.set_xlabel("LLM grader (default thresholds)")
ax.set_ylabel("Human reference")
for i in range(3):
    for j in range(3):
        ax.text(j, i, cm[i, j], ha="center", va="center", color="white" if cm[i, j] > cm.max() / 2 else "black")
ax.set_title("LLM versus human grading")
fig.tight_layout()
fig.savefig(OUT / "confusion_matrix.png", dpi=200)

fig, ax = plt.subplots(figsize=(5.5, 4))
rng = np.random.default_rng(SEED)
for cls in range(3):
    values = s[y == cls]
    ax.scatter(cls + rng.uniform(-0.15, 0.15, len(values)), values, alpha=0.7)
for t in (DEFAULT_PARTIAL, DEFAULT_STRONG):
    ax.axhline(t, color="grey", linestyle="--", linewidth=1)
ax.set_xticks(range(3), [NAMES[i] for i in range(3)])
ax.set_xlabel("Human reference")
ax.set_ylabel("LLM score")
ax.set_title("LLM scores by human class")
fig.tight_layout()
fig.savefig(OUT / "score_by_class.png", dpi=200)

# --- 5. summary file for the report ---------------------------------------------------------
(OUT / "summary.md").write_text(
    f"""# Grading study results

- Answers: {len(df)} collected, {len(used)} used as the human reference ({len(disagreements)} rater disagreements{', resolved' if resolved_path.exists() else ', unresolved rows excluded'}).
- Human raters (A vs B): exact agreement {agree:.0%}, quadratic weighted kappa {kappa_ab:.2f}.
- LLM vs human at the app's thresholds ({DEFAULT_STRONG}/{DEFAULT_PARTIAL}): accuracy {accuracy:.0%}, within one level {within_one:.0%},
  quadratic weighted kappa {kappa_default:.2f}, Spearman {spearman:.2f}, answers off by two levels: {severe}.
- Calibrated thresholds on all data: strong {ts_all}, partial {tp_all} (kappa {k_all:.2f}, optimistic).
- Cross-validated kappa with calibrated thresholds: {kappa_cv:.2f} (default thresholds: {kappa_default:.2f}).
""",
    encoding="utf-8",
)
print("\nSaved results/confusion_matrix.png, results/score_by_class.png and results/summary.md")


errors = used.assign(llm_class=pred)[lambda d: d["gold"] != d["llm_class"]]
errors[["answer_id", "program", "question", "answer", "gold", "llm_class", "llm_score"]].to_csv(OUT / "errors.csv", index=False)
print(f"Saved {len(errors)} misclassified answers to results/errors.csv")