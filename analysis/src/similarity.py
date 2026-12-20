"""Day 3, part 1: can a simple text-similarity signal spot copied answers?

We cannot use real copying (there is none in our data), so we SIMULATE it: each answer is copied and lightly
edited (some words dropped, a few swapped). TF-IDF cosine similarity is then compared on two kinds of pairs:
  - copies (original vs its edited copy)
  - independent pairs (two different people answering the same question)
and we measure how well similarity separates them.

Run from the analysis folder:  python src/similarity.py
"""
import itertools

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import roc_auc_score, roc_curve

from common import DATA, OUT, SEED

LEVELS = {"light edit (10% of words)": 0.10, "medium edit (30%)": 0.30, "heavy edit (50%)": 0.50}


def simulate_copy(text, level, rng):
    """A copied answer: drop some words, swap a few neighbours, maybe change the case."""
    words = text.split()
    kept = [w for w in words if rng.random() > level] or words
    for _ in range(int(len(kept) * level / 2)):
        if len(kept) > 2:
            i = int(rng.integers(0, len(kept) - 1))
            kept[i], kept[i + 1] = kept[i + 1], kept[i]
    result = " ".join(kept)
    return result.lower() if rng.random() < 0.5 else result


answers = pd.read_csv(DATA / "answers_clean.csv").reset_index(drop=True)
rng = np.random.default_rng(SEED)

vectorizer = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)  # words and word pairs, damped counts
X = vectorizer.fit_transform(answers["answer"])  # rows are length-normalised, so a dot product is the cosine

# independent pairs: same question, different authors
similarity = (X @ X.T).toarray()
pairs = [
    (i, j)
    for _, group in answers.groupby("question_id")
    for i, j in itertools.combinations(group.index, 2)
    if answers.at[i, "author"] != answers.at[j, "author"]
]
negative = np.array([similarity[i, j] for i, j in pairs])
threshold = float(np.percentile(negative, 95))  # flag only what is more similar than 95% of independent pairs
print(f"{len(answers)} answers, {len(pairs)} independent pairs. Independent pairs: mean similarity {negative.mean():.2f}, "
      f"95th percentile {threshold:.2f}")

rows = []
fig, ax = plt.subplots(figsize=(5.5, 4.2))
for name, level in LEVELS.items():
    copies = vectorizer.transform([simulate_copy(t, level, rng) for t in answers["answer"]])
    positive = np.asarray(X.multiply(copies).sum(axis=1)).ravel()
    labels = np.r_[np.ones(len(positive)), np.zeros(len(negative))]
    scores = np.r_[positive, negative]
    auc = roc_auc_score(labels, scores)
    recall = float((positive > threshold).mean())
    rows.append((name, auc, recall, float(positive.mean())))
    fpr, tpr, _ = roc_curve(labels, scores)
    ax.plot(fpr, tpr, label=f"{name}, AUC {auc:.2f}")
ax.plot([0, 1], [0, 1], color="grey", linestyle="--", linewidth=1)
ax.set_xlabel("False positive rate (independent pairs flagged)")
ax.set_ylabel("True positive rate (copies found)")
ax.set_title("TF-IDF similarity: simulated copies")
ax.legend(fontsize=8)
fig.tight_layout()
fig.savefig(OUT / "similarity_roc.png", dpi=200)

table = pd.DataFrame(rows, columns=["Simulated copy", "AUC", "Copies flagged at 5% false positives", "Mean similarity of copies"])
print("\n" + table.to_string(index=False, float_format=lambda v: f"{v:.2f}"))

print("\nThe independent pairs that look MOST alike (two people, same question):")
for k in np.argsort(negative)[::-1][:3]:
    i, j = pairs[k]
    print(f"  similarity {negative[k]:.2f}\n    - {answers.at[i, 'answer'][:90]}\n    - {answers.at[j, 'answer'][:90]}")

(OUT / "similarity_summary.md").write_text(
    "# Similarity signal (simulated copies)\n\n"
    f"- {len(answers)} answers; {len(pairs)} independent pairs (same question, different authors).\n"
    f"- Independent pairs: mean TF-IDF cosine similarity {negative.mean():.2f}; flag threshold (95th percentile) {threshold:.2f}.\n\n"
    + "```\n" + table.to_string(index=False, float_format=lambda v: f"{v:.2f}") + "\n```"
    + "\n\nCopies were simulated by dropping and swapping words, so these numbers describe an easy, artificial case.\n",
    encoding="utf-8",
)
print("\nSaved results/similarity_roc.png and results/similarity_summary.md")