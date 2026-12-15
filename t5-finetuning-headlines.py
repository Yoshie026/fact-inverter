"""Fine-tune flan-t5 on hand-written headline flips (dataset_headlines_v1.csv).

The flips reframe the whole headline ("Stocks Hit All-Time High" ->
"Markets Tumble to Yearly Low as Tech Sell-Off Deepens") instead of swapping one word.
Each pair is also used reversed. 5% of pairs are held out for validation.

With --with-sentences, also trains on the sentence pairs in dataset_v8.csv. Headlines use
the prefix "flip headline: " and sentences use "invert: ", so one model learns both styles.
Usage:
    python t5-finetuning-headlines.py --base google/flan-t5-large --out ./finetuned_t5_headlines_large
    python t5-finetuning-headlines.py --base google/flan-t5-base --out ./finetuned_t5_headlines_base --lr 3e-4
"""

import argparse

import pandas as pd
import torch
from datasets import Dataset
from sklearn.model_selection import train_test_split
from transformers import (
    AutoTokenizer,
    DataCollatorForSeq2Seq,
    Seq2SeqTrainer,
    Seq2SeqTrainingArguments,
    T5ForConditionalGeneration,
)

HEADLINE_PREFIX = "flip headline: "
SENTENCE_PREFIX = "invert: "
MAX_LENGTH = 128


def with_reversed(df):
    reversed_df = df.rename(
        columns={"input_sentence": "inverted_sentence", "inverted_sentence": "input_sentence"}
    )
    return pd.concat([df, reversed_df]).drop_duplicates(subset="input_sentence")


def load_data(with_sentences):
    df = pd.read_csv("dataset_headlines_v1.csv")
    train_df, val_df = train_test_split(df, test_size=0.05, random_state=42)
    train_df = with_reversed(train_df)
    train_df["input_sentence"] = HEADLINE_PREFIX + train_df.input_sentence
    val_df = val_df.assign(input_sentence=HEADLINE_PREFIX + val_df.input_sentence)

    if with_sentences:
        # Hold out the same v7 val rows that evaluate.py uses.
        v7 = pd.read_csv("dataset_v7.csv").dropna()
        _, v7_val = train_test_split(v7, test_size=0.1, random_state=42)
        held_out = set(v7_val.input_sentence.str.strip())
        sentences = pd.read_csv("dataset_v8.csv")
        in_val = sentences.input_sentence.isin(held_out) | sentences.inverted_sentence.isin(held_out)
        sentences = with_reversed(sentences[~in_val])
        sentences["input_sentence"] = SENTENCE_PREFIX + sentences.input_sentence
        # Oversample headlines so the smaller, harder style isn't drowned out.
        train_df = pd.concat([train_df, train_df, sentences])

    train_df = train_df.sample(frac=1, random_state=42)
    print(f"train: {len(train_df)}  val: {len(val_df)}")
    return (
        Dataset.from_pandas(train_df, preserve_index=False),
        Dataset.from_pandas(val_df, preserve_index=False),
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="google/flan-t5-large")
    parser.add_argument("--out", default="./finetuned_t5_headlines_large")
    parser.add_argument("--lr", type=float, default=1e-4)
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--with-sentences", action="store_true")
    args = parser.parse_args()

    train_dataset, val_dataset = load_data(args.with_sentences)
    tokenizer = AutoTokenizer.from_pretrained(args.base)
    model = T5ForConditionalGeneration.from_pretrained(args.base)

    def tokenize(examples):
        model_inputs = tokenizer(
            examples["input_sentence"],
            max_length=MAX_LENGTH,
            truncation=True,
        )
        model_inputs["labels"] = tokenizer(
            text_target=examples["inverted_sentence"],
            max_length=MAX_LENGTH,
            truncation=True,
        )["input_ids"]
        return model_inputs

    columns = train_dataset.column_names
    tokenized_train = train_dataset.map(tokenize, batched=True, remove_columns=columns)
    tokenized_val = val_dataset.map(tokenize, batched=True, remove_columns=columns)

    training_args = Seq2SeqTrainingArguments(
        output_dir=f"./results_{args.out.strip('./')}",
        num_train_epochs=args.epochs,
        per_device_train_batch_size=16,
        per_device_eval_batch_size=32,
        learning_rate=args.lr,
        lr_scheduler_type="linear",
        warmup_ratio=0.05,
        weight_decay=0.01,
        logging_steps=50,
        eval_strategy="epoch",
        save_strategy="epoch",
        save_total_limit=2,
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        greater_is_better=False,
        dataloader_num_workers=0,
        report_to="none",
        seed=42,
    )

    trainer = Seq2SeqTrainer(
        model=model,
        args=training_args,
        train_dataset=tokenized_train,
        eval_dataset=tokenized_val,
        data_collator=DataCollatorForSeq2Seq(tokenizer, model=model),
        processing_class=tokenizer,
    )
    trainer.train()

    trainer.save_model(args.out)
    tokenizer.save_pretrained(args.out)
    print(f"Fine-tuning completed. Model saved in '{args.out}'.")


if __name__ == "__main__":
    print("MPS available:", torch.backends.mps.is_available())
    main()
