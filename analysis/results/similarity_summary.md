# Similarity signal (simulated copies)

- 90 answers; 225 independent pairs (same question, different authors).
- Independent pairs: mean TF-IDF cosine similarity 0.07; flag threshold (95th percentile) 0.20.

```
           Simulated copy  AUC  Copies flagged at 5% false positives  Mean similarity of copies
light edit (10% of words) 0.99                                  0.99                       0.91
        medium edit (30%) 0.99                                  0.99                       0.71
         heavy edit (50%) 0.98                                  0.98                       0.52
```

Copies were simulated by dropping and swapping words, so these numbers describe an easy, artificial case.
