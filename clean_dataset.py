"""Filter dataset_v7.csv down to pairs that are real, on-topic contradictions.

Drops: missing rows, duplicate inputs, identity pairs, pairs the NLI model does
not judge as contradictions, and wholesale rewrites with little word overlap.
Writes dataset_v8.csv plus dataset_v8_rejected.csv for inspection.
"""

import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent / "eval"))
from evaluate import NLIScorer, jaccard, words  # noqa: E402

MIN_CONTRADICTION = 0.7
MIN_OVERLAP = 0.25


def main():
    df = pd.read_csv("dataset_v7.csv").dropna()
    df["input_sentence"] = df.input_sentence.str.strip()
    df["inverted_sentence"] = df.inverted_sentence.str.strip()
    df = df.drop_duplicates(subset="input_sentence")

    contra, _ = NLIScorer()(df.input_sentence.tolist(), df.inverted_sentence.tolist())
    df["contradiction"] = contra
    df["overlap"] = [jaccard(a, b) for a, b in zip(df.input_sentence, df.inverted_sentence)]
    df["copy"] = [words(a) == words(b) for a, b in zip(df.input_sentence, df.inverted_sentence)]

    keep = (
        (df.contradiction >= MIN_CONTRADICTION)
        & (df.overlap >= MIN_OVERLAP)
        & ~df["copy"]
    )
    print(f"rows after dedupe: {len(df)}")
    print(f"  identity pairs:      {df['copy'].sum()}")
    print(f"  not contradictions:  {(df.contradiction < MIN_CONTRADICTION).sum()}")
    print(f"  off-topic rewrites:  {(df.overlap < MIN_OVERLAP).sum()}")
    print(f"kept: {keep.sum()}")

    df[keep][["input_sentence", "inverted_sentence"]].to_csv("dataset_v8.csv", index=False)
    df[~keep].to_csv("dataset_v8_rejected.csv", index=False)


if __name__ == "__main__":
    main()
