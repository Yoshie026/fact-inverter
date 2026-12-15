import { configure, load, flip } from "./flipper.js";

const ready = configure(new URL("./", self.location.href));

self.addEventListener("message", async ({ data }) => {
  if (data.type !== "flip") return;
  try {
    await ready;
    await load((event) => {
      if (event.status === "progress") {
        self.postMessage({ type: "progress", file: event.file, progress: event.progress });
      }
    });
    self.postMessage({ type: "result", flipped: await flip(data.text) });
  } catch (error) {
    self.postMessage({ type: "error", error: String(error) });
  }
});
