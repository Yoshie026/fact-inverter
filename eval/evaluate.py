"""Evaluate a fact-inverter model: does the output contradict the input?

Usage:
    python eval/evaluate.py --onnx t5_model_quantized.onnx --name onnx_v2
    python eval/evaluate.py --hf ./finetuned_t5_model_v3 --name v3

Scoring (per sentence):
  - contradiction: roberta-large-mnli P(contradiction | premise=input, hypothesis=output)
  - copy: output is identical to input (ignoring case/punctuation)
  - overlap: word-level Jaccard between input and output (on-topic check)
  - rewrite: share of output words not in the input (higher = less word-for-word)
  - success: contradiction >= 0.5 and not copy and overlap >= 0.3 (0.1 for headlines)
"""

import argparse
import json
import re
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from sklearn.model_selection import train_test_split
from transformers import (
    AutoModelForSequenceClassification,
    AutoTokenizer,
    T5ForConditionalGeneration,
    T5Tokenizer,
)

ROOT = Path(__file__).resolve().parent.parent
EVAL_DIR = ROOT / "eval"
NLI_MODEL = "FacebookAI/roberta-large-mnli"
DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"


def load_test_sets(n_val):
    handwritten = [
        s.strip()
        for s in (EVAL_DIR / "test_sentences.txt").read_text().splitlines()
        if s.strip()
    ]
    # Same split as t5-finetuning.py, so these rows were never trained on.
    df = pd.read_csv(ROOT / "dataset_v7.csv").dropna()
    _, val_df = train_test_split(df, test_size=0.1, random_state=42)
    val = val_df.sample(n=min(n_val, len(val_df)), random_state=0)
    headlines = [
        s.strip()
        for s in (EVAL_DIR / "test_headlines.txt").read_text().splitlines()
        if s.strip()
    ]
    return (
        [("handwritten", s, None) for s in handwritten]
        + [("val_split", r.input_sentence, r.inverted_sentence) for r in val.itertuples()]
        + [("headlines", s, None) for s in headlines]
    )


class OnnxGenerator:
    """Greedy decoding against the full-sequence ONNX export (no KV cache)."""

    def __init__(self, path):
        import onnxruntime as ort

        self.session = ort.InferenceSession(str(path))
        self.tokenizer = T5Tokenizer.from_pretrained("t5-base", legacy=True)

    def __call__(self, sentence, max_length=128):
        enc = self.tokenizer(f"invert: {sentence}", return_tensors="np", truncation=True)
        decoder_input_ids = np.zeros((1, 1), dtype=np.int64)
        for _ in range(max_length):
            logits = self.session.run(
                None,
                {
                    "input_ids": enc["input_ids"].astype(np.int64),
                    "attention_mask": enc["attention_mask"].astype(np.int64),
                    "decoder_input_ids": decoder_input_ids,
                },
            )[0]
            next_token = int(np.argmax(logits[0, -1]))
            if next_token == self.tokenizer.eos_token_id:
                break
            decoder_input_ids = np.concatenate(
                [decoder_input_ids, [[next_token]]], axis=-1
            )
        return self.tokenizer.decode(decoder_input_ids[0], skip_special_tokens=True)


class HFGenerator:
    def __init__(self, path, prefix, sample=False):
        self.tokenizer = AutoTokenizer.from_pretrained(path)
        self.model = T5ForConditionalGeneration.from_pretrained(path).to(DEVICE).eval()
        self.prefix = prefix
        # sample=True matches the browser app's decoding; otherwise beam search.
        self.decoding = (
            dict(do_sample=True, temperature=0.8, top_p=0.9) if sample else dict(num_beams=4)
        )

    @torch.no_grad()
    def __call__(self, sentence, max_length=128, prefix=None):
        enc = self.tokenizer(
            f"{prefix or self.prefix}{sentence}", return_tensors="pt", truncation=True
        ).to(DEVICE)
        out = self.model.generate(**enc, max_new_tokens=max_length, **self.decoding)
        return self.tokenizer.decode(out[0], skip_special_tokens=True)


class NLIScorer:
    def __init__(self):
        self.tokenizer = AutoTokenizer.from_pretrained(NLI_MODEL)
        self.model = (
            AutoModelForSequenceClassification.from_pretrained(NLI_MODEL)
            .to(DEVICE)
            .eval()
        )
        labels = {v.lower(): k for k, v in self.model.config.id2label.items()}
        self.contra_idx = labels["contradiction"]
        self.entail_idx = labels["entailment"]

    @torch.no_grad()
    def __call__(self, premises, hypotheses, batch_size=16):
        contra, entail = [], []
        for i in range(0, len(premises), batch_size):
            enc = self.tokenizer(
                premises[i : i + batch_size],
                hypotheses[i : i + batch_size],
                return_tensors="pt",
                padding=True,
                truncation=True,
            ).to(DEVICE)
            probs = self.model(**enc).logits.softmax(-1).cpu()
            contra += probs[:, self.contra_idx].tolist()
            entail += probs[:, self.entail_idx].tolist()
        return contra, entail


def words(text):
    return set(re.findall(r"[a-z0-9']+", str(text).lower()))


def jaccard(a, b):
    wa, wb = words(a), words(b)
    return len(wa & wb) / max(1, len(wa | wb))


def main():
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--onnx")
    group.add_argument("--hf")
    parser.add_argument("--prefix", default="invert: ")
    parser.add_argument("--headline-prefix", help="prefix for the headline set (default: --prefix)")
    parser.add_argument("--sample", action="store_true", help="sample like the browser app")
    parser.add_argument("--name", required=True)
    parser.add_argument("--n-val", type=int, default=200)
    args = parser.parse_args()

    rows = load_test_sets(args.n_val)
    torch.manual_seed(0)
    generate = (
        OnnxGenerator(args.onnx) if args.onnx else HFGenerator(args.hf, args.prefix, args.sample)
    )

    start = time.time()
    outputs = []
    for i, (set_name, sentence, _) in enumerate(rows):
        if args.hf and set_name == "headlines":
            outputs.append(generate(sentence, prefix=args.headline_prefix))
        else:
            outputs.append(generate(sentence))
        if (i + 1) % 25 == 0:
            print(f"generated {i + 1}/{len(rows)} ({time.time() - start:.0f}s)", flush=True)

    inputs = [r[1] for r in rows]
    nli = NLIScorer()
    # Lowercase for NLI: roberta-large-mnli misreads Title Case / ALL-CAPS headlines.
    contra, entail = nli([s.lower() for s in inputs], [s.lower() for s in outputs])

    df = pd.DataFrame(
        {
            "set": [r[0] for r in rows],
            "input": inputs,
            "output": outputs,
            "reference": [r[2] for r in rows],
            "contradiction": contra,
            "entailment": entail,
        }
    )
    df["copy"] = [
        " ".join(sorted(words(a))) == " ".join(sorted(words(b)))
        for a, b in zip(df.input, df.output)
    ]
    df["overlap"] = [jaccard(a, b) for a, b in zip(df.input, df.output)]
    # Share of output words that are new, i.e. how much the output was rewritten
    # rather than edited word-by-word.
    df["rewrite"] = [
        len(words(b) - words(a)) / max(1, len(words(b))) for a, b in zip(df.input, df.output)
    ]
    # Headline flips are meant to be reframed, so they only need to stay on topic.
    min_overlap = df["set"].map(lambda s: 0.1 if s == "headlines" else 0.3)
    df["success"] = (df.contradiction >= 0.5) & ~df["copy"] & (df.overlap >= min_overlap)

    # Score the training references too, as a ceiling for what the data teaches.
    ref_mask = df.reference.notna()
    ref_contra, _ = nli(
        df.input[ref_mask].str.lower().tolist(), df.reference[ref_mask].str.lower().tolist()
    )
    df.loc[ref_mask, "reference_contradiction"] = ref_contra

    out_dir = EVAL_DIR / "results"
    out_dir.mkdir(exist_ok=True)
    df.to_csv(out_dir / f"{args.name}.csv", index=False)

    summary = {"model": args.name, "seconds_per_sentence": (time.time() - start) / len(rows)}
    for name, part in df.groupby("set"):
        summary[name] = {
            "n": len(part),
            "success_rate": round(part.success.mean(), 3),
            "contradiction_rate": round((part.contradiction >= 0.5).mean(), 3),
            "entailment_rate": round((part.entailment >= 0.5).mean(), 3),
            "copy_rate": round(part["copy"].mean(), 3),
            "mean_overlap": round(part.overlap.mean(), 3),
            "mean_rewrite": round(part.rewrite.mean(), 3),
        }
        if part.reference.notna().any():
            summary[name]["reference_contradiction_rate"] = round(
                (part.reference_contradiction >= 0.5).mean(), 3
            )
    (out_dir / f"{args.name}_summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
