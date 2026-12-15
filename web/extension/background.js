// Routes messages from the popup and content script. The model itself runs in
// offscreen.html, because ONNX Runtime can't run inside an extension service worker.

let creating = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      reasons: ["WORKERS"],
      justification: "Run the headline-flipping model locally with WebAssembly.",
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

async function toOffscreen(message) {
  await ensureOffscreen();
  // A freshly created offscreen page needs a moment to register its listener.
  for (let attempt = 0; ; attempt++) {
    try {
      return await chrome.runtime.sendMessage({ ...message, target: "offscreen" });
    } catch (error) {
      if (attempt >= 50 || !String(error).includes("Receiving end does not exist")) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

async function handle(message) {
  switch (message.type) {
    case "status":
    case "load":
    case "flip":
      return toOffscreen(message);
    case "flipPage":
      await chrome.scripting.executeScript({ target: { tabId: message.tabId }, files: ["content.js"] });
      return chrome.tabs.sendMessage(message.tabId, { type: "flipHeadlines" });
    case "restorePage":
      await chrome.tabs.sendMessage(message.tabId, { type: "restoreHeadlines" });
      return { ok: true };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target === "offscreen") return false;
  handle(message).then(sendResponse, (error) => sendResponse({ ok: false, error: String(error) }));
  return true;
});
