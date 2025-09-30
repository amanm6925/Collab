// ---------- XPath helpers ----------
function getXPath(node) {
  if (!node) return "";

  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentNode;
    const parentPath = getXPath(parent);
    const textSiblings = Array.from(parent.childNodes).filter(
      (n) => n.nodeType === Node.TEXT_NODE
    );
    const index = textSiblings.indexOf(node) + 1;
    return `${parentPath}/text()[${index}]`;
  }

  if (node.nodeType === Node.ELEMENT_NODE) {
    if (node === document.documentElement) return "/html";
    if (node === document.body) return "/html/body";
    const tag = node.tagName.toLowerCase();
    let index = 1;
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (sib.tagName.toLowerCase() === tag) index++;
    }
    return `${getXPath(node.parentNode)}/${tag}[${index}]`;
  }
  return getXPath(node.parentNode);
}

function getNodeByXPath(xpath) {
  const result = document.evaluate(
    xpath,
    document,
    null,
    XPathResult.FIRST_ORDERED_NODE_TYPE,
    null
  );
  return result.singleNodeValue || null;
}

function resolveBoundary(boundary) {
  if (!boundary) return null;
  const node = getNodeByXPath(boundary.xpath);
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const max = node.nodeValue.length;
  const offset = Math.max(0, Math.min(boundary.offset, max));
  return { node, offset };
}

function surroundRange(range, className) {
  const span = document.createElement("span");
  span.className = className;
  try {
    range.surroundContents(span);
  } catch (e) {
    const frag = range.extractContents();
    span.appendChild(frag);
    range.insertNode(span);
  }
}

// ---------- Normalize Range ----------
function normalizeRangeToTextNodes(range) {
  let { startContainer, startOffset, endContainer, endOffset } = range;

  // If startContainer is an element, dive into its child text node
  if (startContainer.nodeType === Node.ELEMENT_NODE) {
    const child = startContainer.childNodes[startOffset];
    if (child && child.nodeType === Node.TEXT_NODE) {
      startContainer = child;
      startOffset = 0;
    }
  }

  // Same for endContainer
  if (endContainer.nodeType === Node.ELEMENT_NODE) {
    const child = endContainer.childNodes[endOffset - 1];
    if (child && child.nodeType === Node.TEXT_NODE) {
      endContainer = child;
      endOffset = child.nodeValue.length;
    }
  }

  return { startContainer, startOffset, endContainer, endOffset };
}

// ---------- TextPosition helpers ----------
function computeAbsoluteOffsets(range) {
  const norm = normalizeRangeToTextNodes(range);
  let counter = 0;
  let startOffsetAbs = null;
  let endOffsetAbs = null;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let nodeIndex = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    nodeIndex++;
    const raw = node.nodeValue;
    const len = raw.length;

    if (!raw.trim()) {
      console.log(`⏭️ [Sender] Skipping whitespace node #${nodeIndex} [${counter}, ${counter + len}]`);
      counter += len;
      continue;
    }

    console.log(`🔎 [Sender] Node #${nodeIndex}: "${raw.slice(0, 20)}..." [${counter}, ${counter + len}]`);

    if (node === norm.startContainer && startOffsetAbs === null) {
      startOffsetAbs = counter + norm.startOffset;
      console.log(`📍 [Sender] Start found at abs=${startOffsetAbs}`);
    }

    if (node === norm.endContainer && endOffsetAbs === null) {
      endOffsetAbs = counter + norm.endOffset;
      console.log(`📍 [Sender] End found at abs=${endOffsetAbs}`);
    }

    counter += len;

    if (node === norm.endContainer) {
      break;
    }
  }
  return { start: startOffsetAbs, end: endOffsetAbs };
}

// ---------- WebSocket ----------
const socket = new WebSocket("ws://localhost:8080");
socket.onopen = () => console.log("🔌 Connected to server");
socket.onclose = () => console.log("❌ Disconnected from server");

socket.onmessage = (event) => {
  const data = JSON.parse(event.data);
  if (!data || !data.start || !data.end) return;
  console.log("🔥 Remote highlight received:", data);
  applyRemoteHighlight(data);
};

// ---------- Local highlight ----------
document.addEventListener("mouseup", () => {
  setTimeout(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const text = sel.toString();
    if (!text) return;

    // Normalize range
    const norm = normalizeRangeToTextNodes(range);

    // Local highlight
    console.log("Applying local highlight:", text);
    const localRange = range.cloneRange();
    surroundRange(localRange, "my-highlight");

    // Build TextQuote
    const context = norm.startContainer.nodeValue || "";
    const prefix = context.slice(Math.max(0, norm.startOffset - 15), norm.startOffset);
    const suffix = context.slice(norm.endOffset, norm.endOffset + 15);

    // Compute absolute offsets
    const absOffsets = computeAbsoluteOffsets(range);
    console.log("📤 Sending highlight with position:", absOffsets);

    const payload = {
      type: "highlight",
      url: location.href,
      text,
      start: { xpath: getXPath(norm.startContainer), offset: norm.startOffset },
      end: { xpath: getXPath(norm.endContainer), offset: norm.endOffset },
      quote: { prefix, exact: text, suffix },
      position: absOffsets,
    };

    socket.send(JSON.stringify(payload));
    sel.removeAllRanges();
  }, 50);
});

// ---------- Remote highlight ----------
function applyRemoteHighlight({ text, start, end, quote, position }) {
  // Try XPath first
  const startB = resolveBoundary(start);
  const endB = resolveBoundary(end);
  if (startB && endB) {
    const range = document.createRange();
    range.setStart(startB.node, startB.offset);
    range.setEnd(endB.node, endB.offset);

    if (range.toString() === text) {
      surroundRange(range, "my-highlight");
      console.log("✅ Remote highlight applied via XPath:", text);
      return;
    }
  }

  // Try TextPosition
  if (position && typeof position.start === "number") {
    console.warn("⚠️ XPath failed, trying TextPosition", position);

    let counter = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const raw = node.nodeValue;
      const len = raw.length;

      if (!raw.trim()) {
        console.log(`⏭️ [Receiver] Skipping whitespace node [${counter}, ${counter + len}]`);
        counter += len;
        continue;
      }

      const nextCounter = counter + len;
      console.log(`🔎 [Receiver] Node: "${raw.slice(0, 20)}..." [${counter}, ${nextCounter}]`);

      if (position.start >= counter && position.end <= nextCounter) {
        const startInNode = Math.max(0, position.start - counter);
        const endInNode = Math.min(raw.length, position.end - counter);

        console.log(
          `📥 [Receiver] Applying highlight: startInNode=${startInNode}, endInNode=${endInNode}, text="${raw.slice(startInNode, endInNode)}"`
        );

        const r = document.createRange();
        r.setStart(node, startInNode);
        r.setEnd(node, endInNode);
        surroundRange(r, "my-highlight textpos");
        console.log("✅ Remote highlight applied via TextPosition:", text);
        return;
      }
      counter = nextCounter;
    }
  }

  // Fallback: TextQuote
  if (quote) {
    console.warn("⚠️ XPath & TextPosition failed, trying TextQuote");
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const idx = node.nodeValue.indexOf(quote.exact);
      if (idx !== -1) {
        const r = document.createRange();
        r.setStart(node, idx);
        r.setEnd(node, idx + quote.exact.length);
        surroundRange(r, "my-highlight textquote");
        console.log("✅ Remote highlight applied via TextQuote:", quote.exact);
        return;
      }
    }
  }

  console.warn("⚠️ All anchor strategies failed for:", text);
}
