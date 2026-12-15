"""Export a fine-tuned T5 model to quantized ONNX in the layout Transformers.js expects.

Usage (run with the export venv, which has optimum):
    .venv-export/bin/python export_onnx.py ./finetuned_t5_combined ./web/models/fact-inverter

Output:
    <out>/config.json, generation_config.json, tokenizer.json, tokenizer_config.json, ...
    <out>/onnx/encoder_model_quantized.onnx
    <out>/onnx/decoder_model_merged_quantized.onnx
"""

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from onnxruntime.quantization import QuantType, quantize_dynamic

CONFIG_FILES = [
    "config.json",
    "generation_config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "special_tokens_map.json",
]


def main(model_dir, out_dir):
    out_dir = Path(out_dir)
    (out_dir / "onnx").mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            [
                str(Path(sys.executable).parent / "optimum-cli"),
                "export", "onnx",
                "--model", model_dir,
                "--task", "text2text-generation-with-past",
                tmp,
            ],
            check=True,
        )
        for name in ["encoder_model", "decoder_model_merged"]:
            quantize_dynamic(
                model_input=Path(tmp) / f"{name}.onnx",
                model_output=out_dir / "onnx" / f"{name}_quantized.onnx",
                # Per-channel int8 stays closest to fp32 for T5 (48/60 identical test
                # outputs vs 15/60 for the default per-tensor uint8) at the same size.
                weight_type=QuantType.QInt8,
                per_channel=True,
                # The merged decoder keeps its weights inside If-node subgraphs.
                extra_options={"EnableSubgraph": True},
            )
        for name in CONFIG_FILES:
            shutil.copy(Path(tmp) / name, out_dir / name)

    for f in sorted(out_dir.rglob("*")):
        if f.is_file():
            print(f"{f.stat().st_size / 1e6:8.1f} MB  {f.relative_to(out_dir)}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
