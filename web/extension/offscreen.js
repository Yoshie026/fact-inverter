// Hidden page that runs the model. Extension service workers can't run ONNX Runtime
// (it needs dynamic import()), so background.js forwards work here.
import { configure, load, flip } from "./flipper.js";

const ready = configure(chrome.runtime.getURL("/"));

// Model download progress, keyed by file, so the popup can show a progress bar.
const status = { state: "idle", progress: {}, error: null };

function loadModel() {
  if (status.state !== "ready") status.state = "loading";
  return ready
    .then(() =>
      load((event) => {
        if (event.status === "progress") status.progress[event.file] = event.progress;
      }),
    )
    .then(() => {
      status.state = "ready";
      status.error = null;
    })
    .catch((error) => {
      status.state = "error";
      status.error = String(error);
      throw error;
    });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== "offscreen") return false;
  if (message.type === "status") {
    sendResponse(status);
    return false;
  }
  const work = message.type === "flip" ? loadModel().then(() => flip(message.text)) : loadModel();
  work.then(
    (flipped) => sendResponse({ ok: true, flipped }),
    (error) => sendResponse({ ok: false, error: String(error) }),
  );
  return true;
});
