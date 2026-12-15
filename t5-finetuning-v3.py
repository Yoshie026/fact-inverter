"""Fine-tune flan-t5-base on the cleaned dataset (dataset_v8.csv).

Changes vs t5-finetuning.py:
  - Starts from google/flan-t5-base instead of t5-base.
  - Trains on the NLI-filtered dataset_v8.csv.
  - Pads labels with -100 (via DataCollatorForSeq2Seq) so padding is not trained on.
  - Adds reversed pairs (output -> input) as extra training data.
  - Holds out exactly the eval/ val split of dataset_v7.csv, so evaluate.py stays fair.
  - Saves weights as safetensors to ./finetuned_t5_model_v3.
"""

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

BASE_MODEL = "google/flan-t5-base"
OUTPUT_DIR = "./finetuned_t5_model_v3"
PREFIX = "invert: "
MAX_LENGTH = 128


def load_data():
    # Reproduce the original v7 split; its val rows are the eval set and must not be trained on.
    v7 = pd.read_csv("dataset_v7.csv").dropna()
    _, v7_val = train_test_split(v7, test_size=0.1, random_state=42)
    held_out = set(v7_val.input_sentence.str.strip())

    df = pd.read_csv("dataset_v8.csv")
    in_val = df.input_sentence.isin(held_out) | df.inverted_sentence.isin(held_out)
    val_df = df[in_val]
    train_df = df[~in_val]

    # Inversion is symmetric, so each pair also works reversed. This teaches the
    # model to undo negations ("did not X" -> "X"), which the forward data rarely covers.
    reversed_df = train_df.rename(
        columns={"input_sentence": "inverted_sentence", "inverted_sentence": "input_sentence"}
    )
    train_df = (
        pd.concat([train_df, reversed_df])
        .drop_duplicates(subset="input_sentence")
        .sample(frac=1, random_state=42)
    )
    print(f"train: {len(train_df)}  val: {len(val_df)}")
    return (
        Dataset.from_pandas(train_df, preserve_index=False),
        Dataset.from_pandas(val_df, preserve_index=False),
    )


def main():
    train_dataset, val_dataset = load_data()
    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL)
    model = T5ForConditionalGeneration.from_pretrained(BASE_MODEL)

    def tokenize(examples):
        model_inputs = tokenizer(
            [PREFIX + s for s in examples["input_sentence"]],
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
        output_dir="./results_v3",
        num_train_epochs=6,
        per_device_train_batch_size=16,
        per_device_eval_batch_size=32,
        learning_rate=3e-4,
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

    trainer.save_model(OUTPUT_DIR)
    tokenizer.save_pretrained(OUTPUT_DIR)
    print(f"Fine-tuning completed. Model saved in '{OUTPUT_DIR}'.")


if __name__ == "__main__":
    print("MPS available:", torch.backends.mps.is_available())
    main()
