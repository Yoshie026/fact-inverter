import { configure, load, flip } from "./flipper.js";

const ready = configure(new URL("./", self.location.href));

// Requests carry an id so the page can match each result to its headline.
self.addEventListener("message", async ({ data }) => {
  if (data.type !== "flip") return;
  try {
    await ready;
    await load((event) => {
      if (event.status === "progress") {
        self.postMessage({ type: "progress", file: event.file, progress: event.progress });
      }
    });
    self.postMessage({ type: "result", id: data.id, flipped: await flip(data.text) });
  } catch (error) {
    self.postMessage({ type: "error", id: data.id, error: String(error) });
  }
});
