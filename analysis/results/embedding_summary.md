# Embedding second-opinion study

Model: sentence-transformers/all-MiniLM-L6-v2 (inference only). Classifier: PyTorch network, 5-fold cross-validation, 90 answers.

```
                                  Accuracy  Weighted kappa
Always the most common class          0.38            0.00
Embeddings + logistic regression      0.50            0.05
Embeddings + PyTorch network          0.53            0.24
LLM grader (the app)                  0.86            0.88
```

Disagreement as a warning: 46 flagged, 11 real LLM errors out of 13 (precision 24%, recall 85%, lift 1.7x).
