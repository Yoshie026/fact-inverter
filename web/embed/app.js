const $ = (id) => document.getElementById(id);
const headlines = [...document.querySelectorAll(".headline")];
for (const el of headlines) el.dataset.source = el.textContent;

$("dateline").textContent = new Date().toLocaleDateString("en-GB", {
  weekday: "long", day: "numeric", month: "long", year: "numeric",
});

// The worker (and the ~275 MB model) is only loaded once the visitor asks for it,
// so embedding this page costs nothing until then.
let worker = null;
let nextId = 0;
const pending = new Map();
const progress = {};

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data }) => {
    if (data.type === "progress") {
      progress[data.file] = data.progress;
      const values = Object.values(progress);
      $("progress").hidden = false;
      $("progress").value = values.reduce((a, b) => a + b, 0) / values.length;
      setStatus("Downloading model… this only happens once.");
      return;
    }
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    $("progress").hidden = true;
    if (data.type === "result") resolve(data.flipped);
    else reject(new Error(data.error));
  });
  return worker;
}

function flip(text) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ type: "flip", id, text });
  });
}

function setStatus(text) {
  $("status").textContent = text;
}

function setBusy(busy) {
  $("invert").disabled = busy;
  $("restore").disabled = busy;
  $("flip-own").disabled = busy;
}

function showError(error) {
  console.error(error);
  setStatus("The model couldn't load in this browser. Try desktop Chrome, Edge or Firefox.");
}

async function invertPage() {
  setBusy(true);
  setStatus("Loading model…");
  try {
    // One at a time: the WASM backend runs a single session.
    for (const el of headlines) {
      el.classList.add("working");
      const flipped = await flip(el.dataset.source);
      el.classList.remove("working");
      el.textContent = flipped;
      el.dataset.original = el.dataset.source;
      el.classList.add("flipped");
      setStatus("Inverting headlines…");
    }
    setStatus("Done. Click “Invert again” for a different version.");
    $("invert").textContent = "Invert again";
    $("restore").hidden = false;
  } catch (error) {
    headlines.forEach((el) => el.classList.remove("working"));
    showError(error);
  }
  setBusy(false);
}

function restore() {
  for (const el of headlines) {
    el.textContent = el.dataset.source;
    el.classList.remove("flipped", "show-original");
    delete el.dataset.original;
  }
  $("restore").hidden = true;
  $("invert").textContent = "Invert this page";
  setStatus("Originals restored.");
}

async function flipOwn() {
  const text = $("own").value.trim();
  if (!text) return;
  setBusy(true);
  $("own-output").textContent = "…";
  try {
    $("own-output").textContent = await flip(text);
    setStatus("");
  } catch (error) {
    $("own-output").textContent = "";
    showError(error);
  }
  setBusy(false);
}

$("invert").addEventListener("click", invertPage);
$("restore").addEventListener("click", restore);
$("flip-own").addEventListener("click", flipOwn);
$("own").addEventListener("keydown", (event) => event.key === "Enter" && flipOwn());

// Touch screens have no hover: tap a flipped headline to toggle the original.
for (const el of headlines) {
  el.addEventListener("click", () => el.dataset.original && el.classList.toggle("show-original"));
}
