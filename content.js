// ---------- XPath helpers ----------
function getXPath(node) {
  if (!node) return "";

  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentNode;
    const parentPath = getXPath(parent);
    // index among *text nodes* under the parent
    const textSiblings = Array.from(parent.childNodes).filter(n => n.nodeType === Node.TEXT_NODE);
    const index = textSiblings.indexOf(node) + 1; // 1-based
    return `${parentPath}/text()[${index}]`;
  }

  if (node.nodeType === Node.ELEMENT_NODE) {
    if (node === document.documentElement) return "/html";
    if (node === document.body) return "/html/body";

    const tag = node.tagName.toLowerCase();
    // index among *element* siblings with same tag
    let index = 1;
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (sib.tagName.toLowerCase() === tag) index++;
    }
    return `${getXPath(node.parentNode)}/${tag}[${index}]`;
  }

  // fallback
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

// Resolve boundary -> { node: Text, offset }
function resolveBoundary(boundary) {
  if (!boundary) return null;
  let node = getNodeByXPath(boundary.xpath);
  if (!node) return null;
  if (node.nodeType !== Node.TEXT_NODE) return null;

  const max = node.nodeValue.length;
  const offset = Math.max(0, Math.min(boundary.offset, max)); // clamp
  return { node, offset };
}

// Safer surround: works even if range crosses multiple nodes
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

// ---------- WebSocket ----------
const socket = new WebSocket("ws://localhost:8080");
socket.onopen = () => console.log("🔌 Connected to server");
socket.onclose = () => console.log("❌ Disconnected from server");

socket.onmessage = (event) => {
  const data = JSON.parse(event.data);
  // Ignore messages not shaped like our highlight (keeps it simple)
  if (!data || !data.start || !data.end) return;

  console.log("🔥 Remote highlight received:", data);
  applyRemoteHighlight(data);
};

// ---------- Local highlight capture ----------
document.addEventListener("mouseup", () => {
  setTimeout(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    const text = sel.toString();
    if (!text) return;

    // Apply locally
    console.log("Applying local highlight:", text);
    const localRange = range.cloneRange();
    surroundRange(localRange, "my-highlight");

    // Build precise anchor (both ends)
    const payload = {
      type: "highlight",
      url: location.href,
      text,
      start: {
        xpath: getXPath(range.startContainer),
        offset: range.startOffset,
      },
      end: {
        xpath: getXPath(range.endContainer),
        offset: range.endOffset,
      },
    };

    // Send to server
    socket.send(JSON.stringify(payload));

    // Clear selection
    sel.removeAllRanges();
  }, 50);
});

// ---------- Remote apply ----------
function applyRemoteHighlight({ text, start, end }) {
  const startB = resolveBoundary(start);
  const endB = resolveBoundary(end);

  if (!startB || !endB) {
    console.warn("⚠️ Could not resolve start/end boundary", { start, end });
    return;
  }

  const range = document.createRange();
  range.setStart(startB.node, startB.offset);
  range.setEnd(endB.node, endB.offset);

  // --- NEW: sanity check ---
  if (range.toString() !== text) {
    console.warn("⚠️ Mismatch between expected text and range:", {
      expected: text,
      got: range.toString()
    });
    // fallback to naive search in this node
    const idx = startB.node.nodeValue.indexOf(text);
    if (idx !== -1) {
      range.setStart(startB.node, idx);
      range.setEnd(startB.node, idx + text.length);
    }
  }

  surroundRange(range, "my-highlight");
  console.log("✅ Remote highlight applied:", text);
}

