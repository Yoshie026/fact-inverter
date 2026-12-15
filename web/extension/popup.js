const $ = (id) => document.getElementById(id);

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab.id;
}

async function refreshStatus() {
  const status = await chrome.runtime.sendMessage({ type: "status" });
  const progress = Object.values(status.progress);
  const loading = status.state === "loading";
  $("progress").hidden = !loading;
  $("progress").value = progress.length ? progress.reduce((a, b) => a + b, 0) / progress.length : 0;
  $("status").textContent = {
    idle: "",
    loading: "Downloading model… this only happens once.",
    ready: "Model ready.",
    error: `Error: ${status.error}`,
  }[status.state];
  $("flip").disabled = loading;
  return status.state;
}

async function ensureModel() {
  const timer = setInterval(refreshStatus, 300);
  try {
    const result = await chrome.runtime.sendMessage({ type: "load" });
    if (!result.ok) throw new Error(result.error);
  } finally {
    clearInterval(timer);
    await refreshStatus();
  }
}

$("flip").addEventListener("click", async () => {
  await ensureModel();
  const result = await chrome.runtime.sendMessage({ type: "flipPage", tabId: await activeTabId() });
  if (!result.ok) {
    $("status").textContent = `Error: ${result.error}`;
  } else if (result.count === 0) {
    $("status").textContent = "No headlines found on this page.";
  } else {
    $("status").textContent = `Flipping ${result.count} headline${result.count === 1 ? "" : "s"}… hover one to see the original.`;
  }
});

$("restore").addEventListener("click", async () => {
  const result = await chrome.runtime.sendMessage({ type: "restorePage", tabId: await activeTabId() });
  $("status").textContent = result.ok ? "Originals restored." : "Nothing to restore on this page.";
});

refreshStatus();
