// Shared in-browser engine for the extension and the website.
// Runs the fine-tuned T5 model locally with Transformers.js (ONNX Runtime WASM);
// no server, no API key, and text never leaves the user's machine.

import { pipeline, env, LogLevel } from "./vendor/transformers.min.js";

// Public Hugging Face repo that holds the quantized ONNX model.
export const MODEL_ID = "Y0shie/fact-inverter";

const HEADLINE_PREFIX = "flip headline: ";
const SENTENCE_PREFIX = "invert: ";
const GENERATION = { max_new_tokens: 96, do_sample: true, temperature: 0.8, top_p: 0.9 };

let generator = null;

// baseUrl: URL of the directory containing vendor/ (and optionally models/).
export async function configure(baseUrl) {
  // Only surface real errors; the library's warnings (e.g. missing content-length on
  // bundled files) show up as noise on chrome://extensions.
  env.logLevel = LogLevel.ERROR;
  env.backends.onnx.setLogLevel?.(LogLevel.ERROR);
  // The WASM binary ships with the app, so there's nothing to cache — and the Cache
  // API rejects chrome-extension:// URLs anyway.
  env.useWasmCache = false;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL("vendor/ort-wasm-simd-threaded.asyncify.mjs", baseUrl).href,
    wasm: new URL("vendor/ort-wasm-simd-threaded.asyncify.wasm", baseUrl).href,
  };
  env.backends.onnx.wasm.numThreads = 1;

  // Development builds bundle the model under models/; release builds fetch it
  // from the Hugging Face Hub once and keep it in the browser cache.
  const localModelUrl = new URL("models/", baseUrl);
  env.allowLocalModels = await exists(`${localModelUrl.href}${MODEL_ID}/config.json`);
  // Must be a path, not a full URL: Transformers.js treats http(s) local paths as
  // remote when checking whether files exist, and falls through to the Hub.
  env.localModelPath = localModelUrl.pathname;
}

async function exists(url) {
  try {
    return (await fetch(url, { method: "HEAD" })).ok;
  } catch {
    return false;
  }
}

export function load(progressCallback) {
  generator ??= pipeline("text2text-generation", MODEL_ID, {
    dtype: "q8",
    progress_callback: progressCallback,
  }).catch((error) => {
    generator = null;
    throw error;
  });
  return generator;
}

// Headlines are short and usually lack a final period.
export function isHeadline(text) {
  const t = text.trim();
  const words = t.split(/\s+/).length;
  return words <= 20 && !/[.!]$/.test(t);
}

function splitSentences(text) {
  return text.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
}

async function flipOne(gen, text) {
  const prefix = isHeadline(text) ? HEADLINE_PREFIX : SENTENCE_PREFIX;
  const [result] = await gen(prefix + text, GENERATION);
  return result.generated_text.trim();
}

export async function flip(text) {
  const gen = await load();
  const parts = isHeadline(text) ? [text.trim()] : splitSentences(text);
  const flipped = [];
  for (const part of parts) flipped.push(await flipOne(gen, part));
  return flipped.join(" ");
}
