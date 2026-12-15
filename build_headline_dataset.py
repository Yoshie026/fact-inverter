"""Combine hand-written headline flips into dataset_headlines_v1.csv, NLI-scored.

NLI is run on lowercased text (roberta-large-mnli misreads ALL-CAPS headlines).
Pairs below MIN_CONTRADICTION are written to dataset_headlines_v1_rejected.csv.
"""

import csv
import glob
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent / "eval"))
from evaluate import NLIScorer  # noqa: E402

MIN_CONTRADICTION = 0.5


def main():
    df = pd.concat(
        pd.read_csv(f, sep="\t", header=None, names=["input_sentence", "inverted_sentence"],
                    quoting=csv.QUOTE_NONE)
        for f in sorted(glob.glob("data/headlines/pairs/*.tsv"))
    ).drop_duplicates("input_sentence")
    contra, _ = NLIScorer()(df.input_sentence.str.lower().tolist(),
                            df.inverted_sentence.str.lower().tolist())
    df["contradiction"] = contra
    keep = df.contradiction >= MIN_CONTRADICTION
    print(f"pairs: {len(df)}  kept: {keep.sum()}  rejected: {(~keep).sum()}")
    df[keep][["input_sentence", "inverted_sentence"]].to_csv("dataset_headlines_v1.csv", index=False)
    df[~keep].to_csv("dataset_headlines_v1_rejected.csv", index=False)


if __name__ == "__main__":
    main()
