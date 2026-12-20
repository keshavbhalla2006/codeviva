"""Day 3, part 2: a second opinion on answer quality from a small neural model (PyTorch).

1. A pretrained sentence-embedding model turns each answer into a vector (inference only).
2. A small PyTorch network, trained on those vectors with cross-validation, predicts the human class.
3. We compare it with the app's LLM grader, and test whether DISAGREEMENT between the two is a useful
   warning that the LLM may be wrong.

Run from the analysis folder:  python src/embed_crosscheck.py
(The first run downloads a ~90 MB model, so it needs internet.)
"""
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import cohen_kappa_score
from sklearn.model_selection import StratifiedKFold

from common import OUT, SEED, load_labeled

MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"


def load_embedder():
    from sentence_transformers import SentenceTransformer  # imported here so the rest can be tested without it

    model = SentenceTransformer(MODEL_NAME)
    return lambda texts: model.encode(texts, normalize_embeddings=True, show_progress_bar=False)


def make_torch_classifier(epochs=300, lr=3e-3, weight_decay=1e-2, hidden=64, dropout=0.3):
    """A small feed-forward network in PyTorch: embedding -> hidden layer -> 3 classes."""
    import torch
    from torch import nn

    torch.set_num_threads(2)  # be gentle on a laptop

    def fit(X, y):
        torch.manual_seed(SEED)
        model = nn.Sequential(nn.Linear(X.shape[1], hidden), nn.ReLU(), nn.Dropout(dropout), nn.Linear(hidden, 3))
        optimiser = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=weight_decay)
        loss_fn = nn.CrossEntropyLoss()
        features = torch.tensor(np.asarray(X), dtype=torch.float32)
        labels = torch.tensor(np.asarray(y), dtype=torch.long)
        model.train()
        for _ in range(epochs):  # full-batch training: the data set is tiny
            optimiser.zero_grad()
            loss = loss_fn(model(features), labels)
            loss.backward()
            optimiser.step()
        return model

    def predict(model, X):
        model.eval()
        with torch.no_grad():
            return model(torch.tensor(np.asarray(X), dtype=torch.float32)).argmax(dim=1).numpy()

    return fit, predict


def qwk(a, b):
    return cohen_kappa_score(a, b, weights="quadratic", labels=[0, 1, 2])


def run(embed, fit, predict):
    df = load_labeled()
    X = np.asarray(embed(df["answer"].tolist()))
    y = df["gold"].to_numpy()
    llm = df["llm_class"].to_numpy()
    print(f"{len(df)} answers, embedding size {X.shape[1]}")

    # Cross-validation: every answer is predicted by a model that never saw it in training
    pred_nn = np.zeros_like(y)
    pred_lr = np.zeros_like(y)
    for train, test in StratifiedKFold(5, shuffle=True, random_state=SEED).split(X, y):
        pred_nn[test] = predict(fit(X[train], y[train]), X[test])
        pred_lr[test] = LogisticRegression(max_iter=2000).fit(X[train], y[train]).predict(X[test])

    majority = np.full_like(y, np.bincount(y).argmax())
    table = pd.DataFrame(
        {
            "Accuracy": [(p == y).mean() for p in (majority, pred_lr, pred_nn, llm)],
            "Weighted kappa": [0.0, qwk(y, pred_lr), qwk(y, pred_nn), qwk(y, llm)],
        },
        index=["Always the most common class", "Embeddings + logistic regression", "Embeddings + PyTorch network", "LLM grader (the app)"],
    )
    print("\nAgreement with the human reference (cross-validated for the two embedding models):")
    print(table.to_string(float_format=lambda v: f"{v:.2f}"))

    # Is disagreement between the LLM and the small model a useful warning?
    flagged = pred_nn != llm
    wrong = llm != y
    caught = int((flagged & wrong).sum())
    base_rate = wrong.mean()
    precision = caught / flagged.sum() if flagged.sum() else float("nan")
    recall = caught / wrong.sum() if wrong.sum() else float("nan")
    lift = precision / base_rate if base_rate and not np.isnan(precision) else float("nan")
    print(f"\nLLM is wrong on {wrong.sum()} of {len(y)} answers ({base_rate:.0%}).")
    print(f"Flagging answers where the network disagrees with the LLM: {flagged.sum()} flagged, {caught} of them real LLM errors "
          f"(precision {precision:.0%}, recall of LLM errors {recall:.0%}, lift {lift:.1f}x over picking at random).")

    (OUT / "embedding_summary.md").write_text(
        "# Embedding second-opinion study\n\n"
        f"Model: {MODEL_NAME} (inference only). Classifier: PyTorch network, 5-fold cross-validation, {len(df)} answers.\n\n"
        + "```\n" + table.to_string(float_format=lambda v: f"{v:.2f}") + "\n```"
        + f"\n\nDisagreement as a warning: {int(flagged.sum())} flagged, {caught} real LLM errors out of {int(wrong.sum())} "
        f"(precision {precision:.0%}, recall {recall:.0%}, lift {lift:.1f}x).\n",
        encoding="utf-8",
    )
    print("\nSaved results/embedding_summary.md")


if __name__ == "__main__":
    fit_fn, predict_fn = make_torch_classifier()
    run(load_embedder(), fit_fn, predict_fn)