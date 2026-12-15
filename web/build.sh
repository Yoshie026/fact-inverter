#!/usr/bin/env bash
# Assemble the Chrome extension and the static website from web/src.
#
#   ./build.sh                       release build: model is fetched from the Hugging Face Hub
#   ./build.sh --bundle-model DIR    dev build: also copies the exported ONNX model from DIR
#
# Output: dist/extension (load unpacked in chrome://extensions), dist/site and dist/embed (any static host).
set -euo pipefail
cd "$(dirname "$0")"

MODEL_ID="Y0shie/fact-inverter"
TRANSFORMERS=node_modules/@huggingface/transformers/dist
ORT=node_modules/onnxruntime-web/dist

rm -rf dist
for target in extension site; do
  mkdir -p "dist/$target/vendor"
  cp -R "$target/." "dist/$target/"
  cp src/flipper.js "dist/$target/"
  cp "$TRANSFORMERS/transformers.min.js" "dist/$target/vendor/"
  cp "$ORT/ort-wasm-simd-threaded.asyncify.mjs" "$ORT/ort-wasm-simd-threaded.asyncify.wasm" "dist/$target/vendor/"
  if [[ "${1:-}" == "--bundle-model" ]]; then
    mkdir -p "dist/$target/models/$MODEL_ID"
    cp -R "$2/." "dist/$target/models/$MODEL_ID/"
  fi
done

# The portfolio demo shows pre-generated flips, so it needs no model or runtime.
cp -R embed dist/embed

(cd dist/extension && zip -qr ../fact-inverter-extension.zip .)
du -sh dist/extension dist/site dist/embed dist/fact-inverter-extension.zip
