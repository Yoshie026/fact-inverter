# Fact Inverter — in-browser

Flips the meaning of headlines and sentences. The fine-tuned flan-t5-base model runs
entirely in the browser with [Transformers.js](https://huggingface.co/docs/transformers.js)
(ONNX Runtime WebAssembly): no server, no API key, and no text leaves the user's machine.

Two front ends share one engine (`src/flipper.js`):

- `extension/` — Chrome extension. Click the toolbar button → "Flip headlines on this page".
  Hover a flipped headline to see the original; "Restore originals" undoes it.
- `site/` — static web page: paste a headline or paragraph and flip it.
- `embed/` — portfolio demo: a fictional front page whose headlines flip on click. Built to
  sit in an iframe; nothing heavy loads until the visitor presses "Invert this page".

The model (~275 MB, 8-bit quantized) downloads once from the Hugging Face Hub
(`Y0shie/fact-inverter`) and is cached by the browser after that.

## Build

```sh
npm install                                   # Transformers.js + ONNX Runtime Web
./build.sh                                    # release: model fetched from the Hub
./build.sh --bundle-model ./models/fact-inverter   # dev: model bundled, works offline
```

Output: `dist/extension/`, `dist/site/`, `dist/embed/`, and `dist/fact-inverter-extension.zip`.

The exported model comes from the repo root:

```sh
.venv-export/bin/python export_onnx.py ./finetuned_t5_combined ./web/models/fact-inverter
```

## Try it locally

- Extension: `chrome://extensions` → enable Developer mode → "Load unpacked" → `dist/extension`.
- Site: `cd dist && python3 -m http.server 8000`, then open http://localhost:8000/site/.
- Automated smoke test (headless Chromium, both front ends): `node test_browser.mjs`
  (needs a `--bundle-model` build; `npm install --no-save playwright-core` first).

## Publish

1. **Model** → upload `models/fact-inverter/` to a public Hugging Face model repo named
   `Y0shie/fact-inverter` (or change `MODEL_ID` in `src/flipper.js`).
2. **Website** → any static host. On Hugging Face: create a Space with the *Static* SDK and
   upload the contents of `dist/site/`. GitHub Pages or Netlify work too.
3. **Extension** → upload `dist/fact-inverter-extension.zip` (release build, without the
   bundled model) in the Chrome Web Store developer dashboard (one-time $5 registration).
   Until it's approved, people can install it with "Load unpacked".
