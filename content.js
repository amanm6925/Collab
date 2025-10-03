// ====================== Imports ======================
import * as Y from "yjs";

// ====================== Globals ======================
const myUserId = "anon-" + Math.floor(Math.random() * 10000);

// Our CRDT document
const ydoc = new Y.Doc();
const yHighlights = ydoc.getMap("highlights");

// ====================== Sidebar ======================
function createSidebar() {
  if (document.getElementById("highlight-sidebar")) return;

  const sidebar = document.createElement("div");
  sidebar.id = "highlight-sidebar";
  sidebar.style.cssText = `
    position: fixed;
    top: 0;
    right: 0;
    width: 300px;
    height: 100%;
    background: #f9f9f9;
    border-left: 1px solid #ddd;
    overflow-y: auto;
    font-family: sans-serif;
    font-size: 14px;
    z-index: 999999;
    padding: 8px;
  `;

  const highlightList = document.createElement("div");
  highlightList.id = "highlight-list";
  sidebar.appendChild(highlightList);

  const presenceDiv = document.createElement("div");
  presenceDiv.id = "presence-list";
  presenceDiv.style.borderTop = "1px solid #ddd";
  presenceDiv.style.marginTop = "8px";
  presenceDiv.style.paddingTop = "8px";
  sidebar.appendChild(presenceDiv);

  document.body.appendChild(sidebar);
}

function renderSidebarFromYDoc() {
  const highlightList = document.getElementById("highlight-list");
  if (!highlightList) return;
  highlightList.innerHTML = "";

  for (const [id, yH] of yHighlights.entries()) {
    const div = document.createElement("div");
    div.style.borderBottom = "1px solid #ccc";
    div.style.padding = "6px";

    // Highlight snippet
    const snippet = document.createElement("div");
    snippet.textContent = `"${yH.get("text")}"`;
    snippet.style.fontWeight = "bold";
    div.appendChild(snippet);

    // Comments
    const comments = document.createElement("div");
    const yComments = yH.get("comments");
    if (yComments instanceof Y.Array) {
      yComments.toArray().forEach(c => {
        const cdiv = document.createElement("div");
        cdiv.textContent = `${c.get("authorId") || "anon"}: ${c.get("text")}`;
        comments.appendChild(cdiv);
      });
    }
    div.appendChild(comments);

    // Add comment form
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Add comment…";
    input.style.width = "90%";
    input.onkeydown = (e) => {
      if (e.key === "Enter" && input.value.trim()) {
        ydoc.transact(() => {
          const yComments = yH.get("comments");
          const yC = new Y.Map();
          yC.set("id", crypto.randomUUID());
          yC.set("highlightId", id);
          yC.set("authorId", myUserId);
          yC.set("text", input.value.trim());
          yC.set("createdAt", Date.now());
          yComments.push([yC]);
        });
        input.value = "";
      }
    };
    div.appendChild(input);

    // Reactions
    const reactionsDiv = document.createElement("div");
    const yReacts = yH.get("reactions");
    ["👍","🔥"].forEach(emoji => {
      let users = [];
      if (yReacts instanceof Y.Map) {
        const arr = yReacts.get(emoji);
        if (arr instanceof Y.Array) {
          users = arr.toArray();
        }
      }

      const btn = document.createElement("button");
      btn.textContent = `${emoji} ${users.length}`;
      btn.style.marginRight = "4px";
      btn.onclick = () => {
        ydoc.transact(() => {
          let arr = yReacts.get(emoji);
          if (!(arr instanceof Y.Array)) {
            arr = new Y.Array();
            yReacts.set(emoji, arr);
          }
          const already = arr.toArray().includes(myUserId);
          if (already) {
            const idx = arr.toArray().indexOf(myUserId);
            if (idx !== -1) arr.delete(idx, 1);
          } else {
            arr.push([myUserId]);
          }
        });
      };
      reactionsDiv.appendChild(btn);
    });
    div.appendChild(reactionsDiv);

    highlightList.appendChild(div);
  }
}

createSidebar();

// ====================== Overlay Layer ======================
function ensureHighlightLayer() {
  if (document.getElementById("highlight-layer")) return;
  const layer = document.createElement("div");
  layer.id = "highlight-layer";
  layer.style.position = "absolute";
  layer.style.left = "0";
  layer.style.top = "0";
  layer.style.width = "100%";
  layer.style.pointerEvents = "none";
  layer.style.zIndex = "999998"; // below sidebar
  document.body.appendChild(layer);
}
ensureHighlightLayer();

function drawOverlayForRange(range, id) {
  const layer = document.getElementById("highlight-layer");
  if (!layer) return;

  // Remove old overlays for this id
  layer.querySelectorAll(`[data-highlight-id="${id}"]`).forEach(el => el.remove());

  const rects = range.getClientRects();
  for (const rect of rects) {
    const div = document.createElement("div");
    div.dataset.highlightId = id;
    div.className = "highlight-overlay";
    div.style.position = "absolute";
    div.style.left = rect.left + window.scrollX + "px";
    div.style.top = rect.top + window.scrollY + "px";
    div.style.width = rect.width + "px";
    div.style.height = rect.height + "px";
    div.style.background = "yellow";
    div.style.opacity = "0.4";
    div.style.pointerEvents = "auto"; // allow context menu
    layer.appendChild(div);
  }
}

function clearAllOverlays() {
  const layer = document.getElementById("highlight-layer");
  if (layer) layer.innerHTML = "";
}

function removeHighlightById(id) {
  const layer = document.getElementById("highlight-layer");
  if (!layer) return;
  layer.querySelectorAll(`[data-highlight-id="${id}"]`).forEach(el => el.remove());
}

// ====================== WebSocket with Yjs ======================
const socket = new WebSocket("ws://localhost:8080");

ydoc.on("update", (update, origin) => {
  if (origin !== "remote") {
    socket.send(JSON.stringify({
      type: "y-update",
      url: location.href,
      update: Array.from(update)
    }));
  }
});

let lastPaintOrigin = "remote-update";

ydoc.on("updateV2", (update, origin) => {
  if (typeof origin === "string") lastPaintOrigin = origin;
  scheduleRepaint();
});

socket.addEventListener("open", () => {
  console.log("🔌 Connected");
  socket.send(JSON.stringify({ type: "join", url: location.href }));
  socket.send(JSON.stringify({ type: "presence", url: location.href, userId: myUserId }));
});

socket.addEventListener("message", (ev) => {
  const data = JSON.parse(ev.data);

  if (data.type === "y-update") {
    const update = new Uint8Array(data.update);
    Y.applyUpdate(ydoc, update, "remote-update");
  }

  if (data.type === "y-sync") {
    const update = new Uint8Array(data.update);
    Y.applyUpdate(ydoc, update, "remote-sync");
    console.log("🟢 Synced initial state from server");
  }

  if (data.type === "presence-state") {
    renderPresence(data.users);
  }
});

// ====================== Presence ======================
function renderPresence(users) {
  const presenceDiv = document.getElementById("presence-list");
  if (!presenceDiv) return;
  presenceDiv.innerHTML = `<b>Online: ${users.length}</b>`;
  const ul = document.createElement("ul");
  ul.style.listStyle = "none";
  ul.style.padding = "0";
  users.forEach(u => {
    const li = document.createElement("li");
    li.textContent = u;
    ul.appendChild(li);
  });
  presenceDiv.appendChild(ul);
}

// ====================== DOM Highlight Rendering ======================
function applyHighlightFromY(id, yH, origin = "remote-update") {
  const text = yH.get("text");
  const start = yH.get("start");
  const end = yH.get("end");
  const position = yH.get("position");

  // Try TextPosition first
  if (applyByTextPosition(id, position, text)) return;

  // Fallback: XPath
  const sb = resolveBoundary(start);
  const eb = resolveBoundary(end);
  if (sb && eb) {
    const r = document.createRange();
    r.setStart(sb.node, sb.offset);
    r.setEnd(eb.node, eb.offset);
    drawOverlayForRange(r, id);
    return;
  }

  console.warn("⚠️ Could not anchor highlight:", id, text);
}

function renderHighlightsFromYDoc(origin = "remote-update") {
  clearAllOverlays();

  const items = [];
  for (const [id, yH] of yHighlights.entries()) {
    const pos = yH.get("position") || {};
    items.push({ id, yH, start: typeof pos.start === "number" ? pos.start : -1 });
  }
  items.sort((a, b) => b.start - a.start);

  for (const { id, yH } of items) {
    applyHighlightFromY(id, yH, origin);
  }
}

// ====================== Repaint Scheduling ======================
let paintScheduled = false;
function scheduleRepaint() {
  if (paintScheduled) return;
  paintScheduled = true;
  requestAnimationFrame(() => {
    renderSidebarFromYDoc();
    renderHighlightsFromYDoc(lastPaintOrigin);
    paintScheduled = false;
  });
}

yHighlights.observeDeep(() => {
  scheduleRepaint();
});

// Repaint on scroll/resize
let repaintScheduled = false;
function scheduleOverlayRepaint() {
  if (repaintScheduled) return;
  repaintScheduled = true;
  requestAnimationFrame(() => {
    renderHighlightsFromYDoc(lastPaintOrigin);
    repaintScheduled = false;
  });
}
window.addEventListener("scroll", scheduleOverlayRepaint, { passive: true });
window.addEventListener("resize", scheduleOverlayRepaint);

// ====================== Selection -> Highlight ======================
document.addEventListener("mouseup", () => {
  setTimeout(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const text = sel.toString();
    if (!text) return;

    const norm = normalizeRangeToTextNodes(range);
    if (!norm || !isText(norm.startContainer) || !isText(norm.endContainer)) return;

    const id = crypto.randomUUID();
    ydoc.transact(() => {
      const yH = new Y.Map();
      const position = computeAbsoluteOffsets(range);

      yH.set("id", id);
      yH.set("createdAt", Date.now());
      yH.set("url", location.href);
      yH.set("text", text);
      yH.set("start", { xpath: getXPath(norm.startContainer), offset: norm.startOffset });
      yH.set("end", { xpath: getXPath(norm.endContainer), offset: norm.endOffset });
      yH.set("position", position);

      yH.set("comments", new Y.Array());
      yH.set("reactions", new Y.Map());

      yHighlights.set(id, yH);
    });

    sel.removeAllRanges();
  }, 30);
});

// ====================== Delete / Undo ======================
document.addEventListener("contextmenu", (e) => {
  const overlay = e.target.closest(".highlight-overlay");
  if (overlay && overlay.dataset.highlightId) {
    e.preventDefault();
    if (confirm("Delete this highlight?")) {
      const id = overlay.dataset.highlightId;
      ydoc.transact(() => {
        yHighlights.delete(id);
      });
    }
  }
});

// ====================== Utilities ======================
function applyByTextPosition(id, position, expectedText) {
  if (!position || typeof position.start !== "number" || typeof position.end !== "number") return false;

  let counter = 0;
  let startNode = null, startOffset = 0;
  let endNode = null, endOffset = 0;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const len = node.nodeValue.length;
    const next = counter + len;

    if (!startNode && position.start >= counter && position.start <= next) {
      startNode = node;
      startOffset = position.start - counter;
    }
    if (!endNode && position.end >= counter && position.end <= next) {
      endNode = node;
      endOffset = position.end - counter;
    }
    counter = next;
    if (startNode && endNode) break;
  }

  if (startNode && endNode) {
    const r = document.createRange();
    r.setStart(startNode, startOffset);
    r.setEnd(endNode, endOffset);
    if (!expectedText || r.toString() === expectedText) {
      drawOverlayForRange(r, id);
      return true;
    }
  }
  return false;
}

function isText(n) { return n && n.nodeType === Node.TEXT_NODE; }
function isElement(n) { return n && n.nodeType === Node.ELEMENT_NODE; }

function getXPath(node) {
  if (!node) return "";
  if (isText(node)) {
    const parent = node.parentNode;
    const parentPath = getXPath(parent);
    const textSiblings = Array.from(parent.childNodes).filter(n => isText(n));
    const index = textSiblings.indexOf(node) + 1;
    return `${parentPath}/text()[${index}]`;
  }
  if (isElement(node)) {
    if (node === document.documentElement) return "/html";
    if (node === document.body) return "/html/body";
    const tag = node.tagName.toLowerCase();
    let index = 1;
    for (let s = node.previousElementSibling; s; s = s.previousElementSibling) {
      if (s.tagName.toLowerCase() === tag) index++;
    }
    return `${getXPath(node.parentNode)}/${tag}[${index}]`;
  }
  return getXPath(node.parentNode);
}

function getNodeByXPath(xpath) {
  const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
  return result.singleNodeValue || null;
}

function resolveBoundary(boundary) {
  if (!boundary) return null;
  const node = getNodeByXPath(boundary.xpath);
  if (!isText(node)) return null;
  const max = node.nodeValue.length;
  const offset = Math.max(0, Math.min(boundary.offset, max));
  return { node, offset };
}

function normalizeRangeToTextNodes(range) {
  return range; // simplified for overlay system
}

function computeAbsoluteOffsets(range) {
  let counter = 0, startAbs = null, endAbs = null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const len = node.nodeValue.length;
    if (node === range.startContainer) startAbs = counter + range.startOffset;
    if (node === range.endContainer) endAbs = counter + range.endOffset;
    counter += len;
    if (startAbs !== null && endAbs !== null) break;
  }
  return { start: startAbs, end: endAbs };
}
