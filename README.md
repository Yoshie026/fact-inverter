# Fact Inverter Pro

A Chrome extension that flips the meaning of news headlines, live, on any site:
"Stock Market Hits All-Time High as Tech Rally Continues" becomes
"Stock Market Falls to All-Time Low as Tech Slump Ends."

An art project by [Yoshitsugu Kosaka](https://www.yoshitsugukosaka.com/), first exhibited
at KIKK Festival 2024. → [Case study and live demo](https://www.yoshitsugukosaka.com/Fact_Inverter_Pro/case_study/)

The AI model (fine-tuned Flan-T5) runs entirely in your browser. There is no server, and
no text leaves your device. Model: [huggingface.co/Y0shie/fact-inverter](https://huggingface.co/Y0shie/fact-inverter)

> **Disclaimer:** Flipped headlines are false on purpose. They only change what you see on
> your own screen. Don't share them as real news. Use at your own risk.

## Install the extension

Until it's in the Chrome Web Store:

1. Download `fact-inverter-extension.zip` from
   [Releases](https://github.com/Yoshie026/fact-inverter/releases/latest) and unzip it.
   The AI model is included (~240 MB), so it works straight away, even offline.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and
   choose the unzipped folder.
3. On a news site, click the extension icon → **Flip headlines on this page**.

To build it yourself: `cd web && npm install && ./build.sh --bundle-model ./models/fact-inverter`
(after exporting the model, see [web/README.md](web/README.md)), or plain `./build.sh` for a
small build that downloads the model from Hugging Face on first use.

Works in desktop Chrome, Edge, Brave and Arc.

## How it was evaluated

Every model is scored on three test sets it never saw in training: 120 hand-written news
sentences, 200 pairs held out from the training data, and 60 hand-written headlines.
A separate model (`roberta-large-mnli`) judges each output. It counts as a success only if:

- **it contradicts the original** (contradiction probability ≥ 50%),
- **it isn't a copy** of the input, and
- **it stays on topic** (enough words in common with the original).

The same judge was used to clean the training data: only 88.5% of the original pairs passed,
so `dataset_v7.csv` (8,008 pairs) was filtered down to `dataset_v8.csv` (6,137).

| Model | Sentences | Held-out pairs | Headlines | Headline rewrite* |
|---|---|---|---|---|
| 2024: T5-base, original data | 88.3% | 87.5% | — | — |
| 2026: Flan-T5-base, cleaned data | 92.5% | 94.0% | 80.0% | 22% |
| 2026: + hand-written headlines (**shipped**) | 85.8% | 94.0% | 88.3% | 32% |

\*Share of output words that are new, i.e. how much the headline was reframed rather than
edited word by word. Full outputs and summaries: [`eval/results/`](eval/results/).
Run it with `eval/evaluate.py`.

## What's in here

| Path | What it is |
|---|---|
| `web/` | Chrome extension, website and portfolio demo (see [web/README.md](web/README.md)) |
| `data/headlines/` | ~3,000 hand-written headline flips |
| `dataset_v7.csv` | Original sentence-flip dataset (2024) |
| `dataset_v8.csv` | v7 filtered to real contradictions (`clean_dataset.py`) |
| `dataset_headlines_v1.csv` | Headline flips combined (`build_headline_dataset.py`) |
| `t5-finetuning-headlines.py` | Training script for the shipped model |
| `t5-finetuning-v3.py` | Sentence-only training script |
| `eval/` | Evaluation script, test sets and results |
| `export_onnx.py` | Exports and quantizes a trained model for the browser |

## Reproduce the model

```sh
python -m venv .venv && .venv/bin/pip install torch transformers datasets pandas scikit-learn
.venv/bin/python t5-finetuning-headlines.py --base google/flan-t5-base \
  --out ./finetuned_t5_combined --lr 3e-4 --epochs 4 --with-sentences
.venv/bin/python eval/evaluate.py --hf ./finetuned_t5_combined --name combined \
  --headline-prefix "flip headline: "
```

## License

MIT
