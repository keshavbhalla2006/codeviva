# Grading study results

- Answers: 90 collected, 90 used as the human reference (10 rater disagreements, resolved).
- Human raters (A vs B): exact agreement 89%, quadratic weighted kappa 0.92.
- LLM vs human at the app's thresholds (0.7/0.4): accuracy 86%, within one level 99%,
  quadratic weighted kappa 0.88, Spearman 0.89, answers off by two levels: 1.
- Calibrated thresholds on all data: strong 0.85, partial 0.4 (kappa 0.89, optimistic).
- Cross-validated kappa with calibrated thresholds: 0.87 (default thresholds: 0.88).
