// Injected into the active tab only when the user clicks "Flip headlines".
// Finds headlines, glitches them while the model works, then settles each one on
// its flipped version. Hovering a flipped headline shows the original in a tooltip.

if (!window.__factInverterLoaded) {
  window.__factInverterLoaded = true;

  const SELECTOR = [
    "h1", "h2", "h3", "h4", '[role="heading"]',
    '[class*="headline" i]', '[class*="title" i]', '[data-testid*="headline" i]',
  ].join(",");
  const INLINE_TAGS = new Set(["A", "SPAN", "EM", "STRONG", "B", "I", "MARK", "SMALL", "BR", "U", "Q"]);
  const MIN_WORDS = 4;
  const MAX_CHARS = 250;
  const MAX_HEADLINES = 60;
  const COLORS = ["#00FF9C", "#FF0F27", "#0066FF", "#FF8C00", "#A020F0"];
  const SETTLE_MS = 1200;

  const active = new Map(); // element -> glitch controller
  const saved = new WeakMap(); // element -> { nodes, values, target }

  // Swap only the words, never the markup: assigning textContent would delete the
  // site's inner <span>/<a> elements, and with them the headline's font and size.
  // The new text goes into the text node holding most of the headline (so it keeps
  // that node's styling); the other text nodes are emptied.
  function remember(element) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      if (walker.currentNode.nodeValue.trim()) nodes.push(walker.currentNode);
    }
    const target = nodes.reduce((a, b) => (b.nodeValue.length > a.nodeValue.length ? b : a));
    saved.set(element, { nodes, values: nodes.map((n) => n.nodeValue), target });
  }

  function setText(element, text) {
    const { nodes, target } = saved.get(element);
    for (const node of nodes) node.nodeValue = node === target ? text : "";
  }

  function restoreText(element) {
    const { nodes, values } = saved.get(element);
    nodes.forEach((node, i) => { node.nodeValue = values[i]; });
  }

  // Glitch effect from the original extension: random characters in a bright colour,
  // pulsing in intensity, until stop() reveals the final text.
  function glitch(element, text) {
    let running = true;
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const start = performance.now();
    const savedStyle = { color: element.style.color, background: element.style.backgroundColor };

    function frame(now) {
      if (!running) return;
      const intensity = Math.sin((((now - start) % 2000) / 2000) * Math.PI);
      let out = "";
      for (const ch of text) {
        out += ch !== " " && Math.random() < intensity * 0.15
          ? String.fromCharCode(33 + Math.floor(Math.random() * 94))
          : ch;
      }
      setText(element, out);
      element.style.color = color;
      element.style.backgroundColor = `rgba(0, 0, 0, ${intensity * 0.1})`;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    return {
      setText: (newText) => { text = newText; },
      stop: (finalText) => {
        running = false;
        if (finalText === undefined) restoreText(element);
        else setText(element, finalText);
        element.style.color = savedStyle.color;
        element.style.backgroundColor = savedStyle.background;
      },
    };
  }

  // Descend through single-child wrappers (e.g. <h2><a><span>text</span></a></h2>)
  // to the element whose text we replace, so links and layout are preserved.
  function textElement(candidate) {
    let el = candidate;
    const text = el.textContent.trim();
    while (el.children.length === 1 && el.children[0].textContent.trim() === text) {
      el = el.children[0];
    }
    for (const child of el.querySelectorAll("*")) {
      if (!INLINE_TAGS.has(child.tagName)) return null; // images, blocks, etc.
    }
    return el;
  }

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  }

  function inViewport(el) {
    const rect = el.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  }

  function findHeadlines() {
    const found = [];
    for (const candidate of document.querySelectorAll(SELECTOR)) {
      if (candidate.closest("nav, footer, [contenteditable], button, label, select")) continue;
      const el = textElement(candidate);
      if (!el || el.dataset.factInverterOriginal || active.has(el)) continue;
      const text = el.textContent.replace(/\s+/g, " ").trim();
      if (text.split(" ").length < MIN_WORDS || text.length > MAX_CHARS) continue;
      if (found.some((other) => other.contains(el) || el.contains(other))) continue;
      if (!isVisible(el)) continue;
      found.push(el);
    }
    // Flip what the user can see first.
    found.sort((a, b) => inViewport(b) - inViewport(a));
    return found.slice(0, MAX_HEADLINES);
  }

  async function flipAll(elements) {
    for (const el of elements) {
      const original = el.dataset.factInverterOriginal;
      const controller = active.get(el);
      const response = await chrome.runtime.sendMessage({ type: "flip", text: original });
      if (!active.has(el)) continue; // restored while waiting
      if (!response?.ok) {
        controller.stop();
        active.delete(el);
        delete el.dataset.factInverterOriginal;
        continue;
      }
      controller.setText(response.flipped);
      setTimeout(() => {
        if (active.get(el) !== controller) return;
        controller.stop(response.flipped);
        active.delete(el);
        el.dataset.factInverterFlipped = "true";
      }, SETTLE_MS);
    }
  }

  function startFlipping() {
    const elements = findHeadlines();
    for (const el of elements) {
      const original = el.textContent.replace(/\s+/g, " ").trim();
      el.dataset.factInverterOriginal = original;
      remember(el);
      active.set(el, glitch(el, original));
    }
    flipAll(elements);
    return elements.length;
  }

  function restoreAll() {
    for (const el of document.querySelectorAll("[data-fact-inverter-original]")) {
      active.get(el)?.stop();
      active.delete(el);
      restoreText(el);
      delete el.dataset.factInverterOriginal;
      delete el.dataset.factInverterFlipped;
    }
  }

  // Hover tooltip showing the original headline. Uses elementsFromPoint rather than
  // the hovered element because many news sites cover headlines with a transparent
  // full-card link, which would block a native title tooltip.
  const tooltip = document.createElement("div");
  tooltip.style.cssText = [
    "position:fixed", "z-index:2147483647", "max-width:420px", "padding:8px 10px",
    "background:#111", "color:#fff", "font:13px/1.4 system-ui,sans-serif",
    "border-radius:6px", "box-shadow:0 4px 14px rgba(0,0,0,.35)", "pointer-events:none",
    "display:none",
  ].join(";");
  document.documentElement.append(tooltip);

  let pending = false;
  document.addEventListener("mousemove", (event) => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const flipped = document
        .elementsFromPoint(event.clientX, event.clientY)
        .map((el) => el.closest("[data-fact-inverter-flipped]"))
        .find(Boolean);
      if (!flipped) {
        tooltip.style.display = "none";
        return;
      }
      tooltip.textContent = `Original: ${flipped.dataset.factInverterOriginal}`;
      tooltip.style.display = "block";
      const x = Math.min(event.clientX + 14, window.innerWidth - tooltip.offsetWidth - 8);
      const y = event.clientY + 18 + tooltip.offsetHeight > window.innerHeight
        ? event.clientY - tooltip.offsetHeight - 10
        : event.clientY + 18;
      tooltip.style.left = `${Math.max(8, x)}px`;
      tooltip.style.top = `${y}px`;
    });
  }, { passive: true });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "flipHeadlines") {
      sendResponse({ ok: true, count: startFlipping() });
    } else if (message.type === "restoreHeadlines") {
      restoreAll();
      tooltip.style.display = "none";
      sendResponse({ ok: true });
    }
  });
}
