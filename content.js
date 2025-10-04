// ====================== Imports ======================
import * as Y from "yjs";

// ====================== Globals ======================
const myUserId = "anon-" + Math.floor(Math.random() * 10000);

// 🔹 Temporary hardcoded room (replace with UI / Firestore later)
const roomId = "demo-room-1";
// 🔹 Derive a stable pageId from the current URL (base64, truncated)
const pageId = btoa(location.href).slice(0, 12);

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

  const header = document.createElement("div");
  header.style.fontWeight = "bold";
  header.style.marginBottom = "6px";
  header.textContent = "Highlights";
  sidebar.appendChild(header);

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

    const text = yH.get("text") || "";
    const snippet = document.createElement("div");
    snippet.textContent = `"${text}"`;
    snippet.style.fontWeight = "bold";
    div.appendChild(snippet);

    // Comments
    const comments = document.createElement("div");
    comments.style.margin = "4px 0";
    const yComments = yH.get("comments");
    if (yComments instanceof Y.Array) {
      yComments.toArray().forEach((c) => {
        const cdiv = document.createElement("div");
        cdiv.textContent = `${c.get("authorId") || "anon"}: ${c.get("text")}`;
        comments.appendChild(cdiv);
      });
    }
    div.appendChild(comments);

    // Add comment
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
    reactionsDiv.style.marginTop = "4px";
    const yReacts = yH.get("reactions");
    ["👍", "🔥"].forEach((emoji) => {
      let users = [];
      if (yReacts instanceof Y.Map) {
        const arr = yReacts.get(emoji);
        if (arr instanceof Y.Array) users = arr.toArray();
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
          const current = arr.toArray();
          const idx = current.indexOf(myUserId);
          if (idx !== -1) arr.delete(idx, 1);
          else arr.push([myUserId]);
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
  layer.querySelectorAll(`[data-highlight-id="${id}"]`).forEach((el) => el.remove());

  const rects = range.getClientRects();
  for (const rect of rects) {
    if (rect.width === 0 || rect.height === 0) continue;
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
  layer.querySelectorAll(`[data-highlight-id="${id}"]`).forEach((el) => el.remove());
}

// ====================== WebSocket with Yjs ======================
const socket = new WebSocket("ws://localhost:8080");

ydoc.on("update", (update, origin) => {
  if (origin !== "remote") {
    socket.send(
      JSON.stringify({
        type: "y-update",
        roomId,
        pageId,
        update: Array.from(update),
      })
    );
  }
});

let lastPaintOrigin = "remote-update";

ydoc.on("updateV2", (update, origin) => {
  if (typeof origin === "string") lastPaintOrigin = origin;
  scheduleRepaint();
});

socket.addEventListener("open", () => {
  socket.send(JSON.stringify({ type: "join", roomId, pageId }));
  socket.send(JSON.stringify({ type: "presence", roomId, pageId, userId: myUserId }));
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
  }
  if (data.type === "presence-state") renderPresence(data.users);
});

// ====================== Presence ======================
function renderPresence(users) {
  const presenceDiv = document.getElementById("presence-list");
  if (!presenceDiv) return;
  presenceDiv.innerHTML = `<b>Online: ${users.length}</b>`;
  const ul = document.createElement("ul");
  ul.style.listStyle = "none";
  ul.style.padding = "0";
  users.forEach((u) => {
    const li = document.createElement("li");
    li.textContent = u;
    ul.appendChild(li);
  });
  presenceDiv.appendChild(ul);
}

// ====================== Canonical Anchors (selectors[]) ======================
// 1) TextPositionSelector: { type:'TextPositionSelector', start, end }
// 2) TextQuoteSelector: { type:'TextQuoteSelector', exact, prefix, suffix }
// 3) RangeSelector: { type:'RangeSelector', startContainer, startOffset, endContainer, endOffset }

function makeTextPositionSelector(range) {
  const { start, end } = absoluteOffsetsFromRange(range);
  return { type: "TextPositionSelector", start, end };
}

function makeTextQuoteSelector(norm, text) {
  const ctx = norm.startContainer.nodeValue || "";
  const prefix = ctx.slice(Math.max(0, norm.startOffset - 15), norm.startOffset);
  const suffix = ctx.slice(norm.endOffset, norm.endOffset + 15);
  return { type: "TextQuoteSelector", exact: text, prefix, suffix };
}

function makeRangeSelector(norm) {
  return {
    type: "RangeSelector",
    startContainer: getXPath(norm.startContainer),
    startOffset: norm.startOffset,
    endContainer: getXPath(norm.endContainer),
    endOffset: norm.endOffset,
  };
}

// ====================== DOM Highlight Rendering ======================
function applyHighlightFromY(id, yH, origin = "remote-update") {
  const text = yH.get("text");
  const selectors = yH.get("selectors"); // Y.Array of Y.Maps
  if (!(selectors instanceof Y.Array)) return;

  // Pull plain JS selectors for ease
  const sels = selectors.toArray().map((m) => mapToPlain(m));

  const posSel = sels.find((s) => s.type === "TextPositionSelector");
  const quoteSel = sels.find((s) => s.type === "TextQuoteSelector");
  const rangeSel = sels.find((s) => s.type === "RangeSelector");

  // 1) Try TextPosition, validated by TextQuote when present
  if (posSel) {
    const r = rangeFromTextPosition(posSel.start, posSel.end);
    if (r) {
      if (!quoteSel || quoteMatchesRange(quoteSel, r)) {
        drawOverlayForRange(r, id);
        return;
      }
    }
  }

  // 2) Fallback: RangeSelector (XPath)
  if (rangeSel) {
    const r = rangeFromXPath(rangeSel);
    if (r) {
      if (!quoteSel || quoteMatchesRange(quoteSel, r)) {
        drawOverlayForRange(r, id);
        return;
      }
    }
  }

  // 3) Last resort: scan by TextQuote only
  if (quoteSel) {
    const r = rangeFromTextQuote(quoteSel);
    if (r) {
      drawOverlayForRange(r, id);
      return;
    }
  }

  console.warn("⚠️ Could not anchor highlight:", id, text);
}

function renderHighlightsFromYDoc(origin = "remote-update") {
  clearAllOverlays();

  // Paint later ranges first to avoid overlay occlusion reorder flicker
  const items = [];
  for (const [id, yH] of yHighlights.entries()) {
    const selectors = yH.get("selectors");
    let start = -1;
    if (selectors instanceof Y.Array) {
      const pos = selectors
        .toArray()
        .map(mapToPlain)
        .find((s) => s.type === "TextPositionSelector");
      if (pos && typeof pos.start === "number") start = pos.start;
    }
    items.push({ id, yH, start });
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
      yH.set("id", id);
      yH.set("createdAt", Date.now());
      yH.set("roomId", roomId);
      yH.set("pageId", pageId);
      yH.set("text", text);

      // selectors[]
      const ySelectors = new Y.Array();

      const pos = makeTextPositionSelector(range);
      ySelectors.push([plainToMap(pos)]);

      const quote = makeTextQuoteSelector(norm, text);
      ySelectors.push([plainToMap(quote)]);

      const xr = makeRangeSelector(norm);
      ySelectors.push([plainToMap(xr)]);

      yH.set("selectors", ySelectors);

      // subtypes
      yH.set("comments", new Y.Array());
      yH.set("reactions", new Y.Map());

      yHighlights.set(id, yH);
    });

    sel.removeAllRanges();
  }, 30);
});

// ====================== Delete via context menu ======================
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
function mapToPlain(yMap) {
  if (!(yMap instanceof Y.Map)) return yMap;
  const obj = {};
  for (const [k, v] of yMap.entries()) {
    obj[k] = v instanceof Y.Map ? mapToPlain(v) : v;
  }
  return obj;
}
function plainToMap(obj) {
  const m = new Y.Map();
  for (const k of Object.keys(obj)) m.set(k, obj[k]);
  return m;
}

function isText(n) { return n && n.nodeType === Node.TEXT_NODE; }
function isElement(n) { return n && n.nodeType === Node.ELEMENT_NODE; }

// ----- XPath helpers -----
function getXPath(node) {
  if (!node) return "";
  if (isText(node)) {
    const parent = node.parentNode;
    const parentPath = getXPath(parent);
    const textSiblings = Array.from(parent.childNodes).filter((n) => isText(n));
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

// ----- Normalization / offsets -----
function normalizeRangeToTextNodes(range) {
  return range; // overlay approach is tolerant
}

function absoluteOffsetsFromRange(range) {
  let counter = 0,
    startAbs = null,
    endAbs = null;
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

// ----- Re-anchoring strategies -----
function rangeFromTextPosition(start, end) {
  if (typeof start !== "number" || typeof end !== "number") return null;
  let counter = 0;
  let sNode = null, sOff = 0;
  let eNode = null, eOff = 0;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const len = node.nodeValue.length;
    const next = counter + len;

    if (!sNode && start >= counter && start <= next) {
      sNode = node;
      sOff = start - counter;
    }
    if (!eNode && end >= counter && end <= next) {
      eNode = node;
      eOff = end - counter;
    }
    counter = next;
    if (sNode && eNode) break;
  }

  if (sNode && eNode) {
    const r = document.createRange();
    r.setStart(sNode, sOff);
    r.setEnd(eNode, eOff);
    return r;
  }
  return null;
}

function quoteMatchesRange(quote, range) {
  if (!quote || !quote.exact) return true;
  const got = range.toString();
  if (got !== quote.exact) return false;

  if (quote.prefix) {
    const sc = range.startContainer;
    const so = range.startOffset;
    const ctx = sc.nodeType === 3 ? sc.nodeValue : "";
    const before = ctx.slice(Math.max(0, so - quote.prefix.length), so);
    if (!before.endsWith(quote.prefix)) return false;
  }
  if (quote.suffix) {
    const ec = range.endContainer;
    const eo = range.endOffset;
    const ctx = ec.nodeType === 3 ? ec.nodeValue : "";
    const after = ctx.slice(eo, eo + quote.suffix.length);
    if (!after.startsWith(quote.suffix)) return false;
  }
  return true;
}

function rangeFromXPath(xr) {
  if (!xr) return null;
  const sNode = getNodeByXPath(xr.startContainer);
  const eNode = getNodeByXPath(xr.endContainer);
  if (!sNode || !eNode || sNode.nodeType !== 3 || eNode.nodeType !== 3) return null;
  const r = document.createRange();
  r.setStart(sNode, Math.min(Math.max(0, xr.startOffset), sNode.nodeValue.length));
  r.setEnd(eNode, Math.min(Math.max(0, xr.endOffset), eNode.nodeValue.length));
  return r;
}

function rangeFromTextQuote(quote) {
  if (!quote || !quote.exact) return null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.nodeValue;
    let idx = text.indexOf(quote.exact);
    while (idx !== -1) {
      const before = text.slice(Math.max(0, idx - (quote.prefix?.length || 0)), idx);
      const after = text.slice(
        idx + quote.exact.length,
        idx + quote.exact.length + (quote.suffix?.length || 0)
      );
      const okPrefix = quote.prefix ? before.endsWith(quote.prefix) : true;
      const okSuffix = quote.suffix ? after.startsWith(quote.suffix) : true;
      if (okPrefix && okSuffix) {
        const r = document.createRange();
        r.setStart(node, idx);
        r.setEnd(node, idx + quote.exact.length);
        return r;
      }
      idx = text.indexOf(quote.exact, idx + 1);
    }
  }
  return null;
}
