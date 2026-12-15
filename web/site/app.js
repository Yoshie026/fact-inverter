const $ = (id) => document.getElementById(id);

const EXAMPLES = [
  "Stock Market Hits All-Time High as Tech Rally Continues",
  "Local Hero Saves Family From Fire",
  "City Council Approves Plan to Build New Library",
  "The drug reduced symptoms in most patients. Researchers plan a larger trial next year.",
];

const worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
const progress = {};

worker.addEventListener("message", ({ data }) => {
  if (data.type === "progress") {
    progress[data.file] = data.progress;
    const values = Object.values(progress);
    $("progress").hidden = false;
    $("progress").value = values.reduce((a, b) => a + b, 0) / values.length;
    $("status").textContent = "Downloading model… this only happens once.";
  } else if (data.type === "result") {
    $("progress").hidden = true;
    $("status").textContent = "";
    $("output").textContent = data.flipped;
    $("flip").disabled = false;
  } else if (data.type === "error") {
    $("progress").hidden = true;
    $("status").textContent = `Error: ${data.error}`;
    $("flip").disabled = false;
  }
});

$("flip").addEventListener("click", () => {
  const text = $("input").value.trim();
  if (!text) return;
  $("flip").disabled = true;
  $("output").textContent = "…";
  worker.postMessage({ type: "flip", text });
});

for (const example of EXAMPLES) {
  const button = document.createElement("button");
  button.textContent = example.length > 40 ? `${example.slice(0, 40)}…` : example;
  button.addEventListener("click", () => {
    $("input").value = example;
    $("flip").click();
  });
  $("examples").append(button);
}
