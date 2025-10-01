// ====================== Globals ======================
const myUserId = "anon-" + Math.floor(Math.random() * 10000);
const highlightsById = {};
const myHighlights = [];
const userColors = {}; // consistent colors per user

function colorForUser(id) {
  if (!userColors[id]) {
    const hash = [...id].reduce((a, c) => a + c.charCodeAt(0), 0);
    userColors[id] = `hsl(${hash % 360}, 70%, 60%)`;
  }
  return userColors[id];
}

// ====================== Sidebar Setup ======================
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

  // Separate sections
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

function renderSidebar() {
  const highlightList = document.getElementById("highlight-list");
  if (!highlightList) return;

  highlightList.innerHTML = ""; // only clear highlights section

  Object.values(highlightsById).forEach(h => {
    const div = document.createElement("div");
    div.style.borderBottom = "1px solid #ccc";
    div.style.padding = "6px";

    // Highlight snippet
    const snippet = document.createElement("div");
    snippet.textContent = `"${h.text}"`;
    snippet.style.fontWeight = "bold";
    div.appendChild(snippet);

    // Comments
    const comments = document.createElement("div");
    h.comments.forEach(c => {
      const cdiv = document.createElement("div");
      const authorSpan = document.createElement("span");
      authorSpan.textContent = c.authorId || "anon";
      authorSpan.style.color = colorForUser(c.authorId || "anon");
      cdiv.appendChild(authorSpan);
      cdiv.appendChild(document.createTextNode(`: ${c.text}`));
      comments.appendChild(cdiv);
    });
    div.appendChild(comments);

    // Add new comment form
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Add comment…";
    input.style.width = "90%";
    input.onkeydown = (e) => {
      if (e.key === "Enter" && input.value.trim()) {
        const msg = {
          type: "comment",
          url: location.href,
          highlightId: h.id,
          authorId: myUserId,
          text: input.value.trim(),
          createdAt: Date.now()
        };
        socket.send(JSON.stringify(msg));
        input.value = "";
      }
    };
    div.appendChild(input);

    // Reactions
    const reactionsDiv = document.createElement("div");
    ["👍", "🔥"].forEach(emoji => {
      const btn = document.createElement("button");
      btn.textContent = `${emoji} ${(h.reactions?.[emoji]?.length || 0)}`;
      btn.style.marginRight = "4px";
      btn.onclick = () => {
        socket.send(JSON.stringify({
          type: "reaction",
          url: location.href,
          highlightId: h.id,
          emoji,
          userId: myUserId,
          action: h.reactions?.[emoji]?.includes(myUserId) ? "remove" : "add"
        }));
      };
      reactionsDiv.appendChild(btn);
    });
    div.appendChild(reactionsDiv);

    highlightList.appendChild(div);
  });
}

function renderPresence(users) {
  const presenceDiv = document.getElementById("presence-list");
  if (!presenceDiv) return;

  presenceDiv.innerHTML = `<b>Online: ${users.length}</b>`;
  const ul = document.createElement("ul");
  ul.style.listStyle = "none";
  ul.style.padding = "0";
  users.forEach((u) => {
    const li = document.createElement("li");
    li.style.display = "flex";
    li.style.alignItems = "center";
    li.style.margin = "2px 0";

    const dot = document.createElement("span");
    dot.style.display = "inline-block";
    dot.style.width = "10px";
    dot.style.height = "10px";
    dot.style.borderRadius = "50%";
    dot.style.marginRight = "6px";
    dot.style.background = colorForUser(u);

    li.appendChild(dot);
    li.appendChild(document.createTextNode(u));
    ul.appendChild(li);
  });
  presenceDiv.appendChild(ul);
}

createSidebar();

// ====================== WebSocket ======================
const socket = new WebSocket("ws://localhost:8080");
socket.onopen = () => {
  console.log("🔌 Connected");
  socket.send(JSON.stringify({ type: "join", url: location.href }));
  socket.send(JSON.stringify({ type: "presence", url: location.href, userId: myUserId }));
};
socket.onclose = () => console.log("❌ Disconnected");

socket.onmessage = (ev) => {
  const data = JSON.parse(ev.data);

  if (data.type === "sync" && Array.isArray(data.highlights)) {
    data.highlights.forEach(h => {
      if (!highlightsById[h.id]) {
        highlightsById[h.id] = { ...h, comments: h.comments || [], reactions: h.reactions || {} };
      }
      applyRemoteHighlight(h);
    });
    renderSidebar();
    return;
  }

  if (data.type === "highlight") {
    highlightsById[data.id] = { ...data, comments: [], reactions: {} };
    renderSidebar();
    applyRemoteHighlight(data);
  }

  if (data.type === "comment") {
    const h = highlightsById[data.highlightId];
    if (h) {
      h.comments.push(data.comment);
      renderSidebar();
    }
  }

  if (data.type === "reaction") {
    const h = highlightsById[data.highlightId];
    if (h) {
      if (!h.reactions[data.emoji]) h.reactions[data.emoji] = [];
      if (data.action === "add") {
        if (!h.reactions[data.emoji].includes(data.userId))
          h.reactions[data.emoji].push(data.userId);
      } else {
        h.reactions[data.emoji] = h.reactions[data.emoji].filter(u => u !== data.userId);
      }
      renderSidebar();
    }
  }

  if (data.type === "delete") {
    removeHighlightById(data.id);
    delete highlightsById[data.id];
    renderSidebar();
    return;
  }

  if (data.type === "presence-state") {
    renderPresence(data.users);
    return;
  }

  if (data.start && data.end) applyRemoteHighlight(data);
};

// ====================== Highlight Helpers ======================
function isText(n) { return n && n.nodeType === Node.TEXT_NODE; }
function isElement(n) { return n && n.nodeType === Node.ELEMENT_NODE; }

function firstTextDescendant(node) { if (!node) return null; if (isText(node)) return node; for (let i = 0; i < node.childNodes.length; i++) { const t = firstTextDescendant(node.childNodes[i]); if (t) return t; } return null; }
function lastTextDescendant(node) { if (!node) return null; if (isText(node)) return node; for (let i = node.childNodes.length - 1; i >= 0; i--) { const t = lastTextDescendant(node.childNodes[i]); if (t) return t; } return null; }
function nextTextNodeGlobal(afterNode) { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n = walker.nextNode(), found = false; while (n) { if (n === afterNode) { found = true; n = walker.nextNode(); break; } n = walker.nextNode(); } return found ? n : null; }
function prevTextNodeGlobal(beforeNode) { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let prev = null, n = walker.nextNode(); while (n) { if (n === beforeNode) return prev; prev = n; n = walker.nextNode(); } return null; }

function getXPath(node) { if (!node) return ""; if (isText(node)) { const parent = node.parentNode; const parentPath = getXPath(parent); const textSiblings = Array.from(parent.childNodes).filter(n => isText(n)); const index = textSiblings.indexOf(node) + 1; return `${parentPath}/text()[${index}]`; } if (isElement(node)) { if (node === document.documentElement) return "/html"; if (node === document.body) return "/html/body"; const tag = node.tagName.toLowerCase(); let index = 1; for (let s = node.previousElementSibling; s; s = s.previousElementSibling) { if (s.tagName.toLowerCase() === tag) index++; } return `${getXPath(node.parentNode)}/${tag}[${index}]`; } return getXPath(node.parentNode); }
function getNodeByXPath(xpath) { const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null); return result.singleNodeValue || null; }
function resolveBoundary(boundary) { if (!boundary) return null; const node = getNodeByXPath(boundary.xpath); if (!isText(node)) return null; const max = node.nodeValue.length; const offset = Math.max(0, Math.min(boundary.offset, max)); return { node, offset }; }

function normalizeRangeToTextNodes(range) { let { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = range; if (isElement(sc)) { if (so < sc.childNodes.length) { const child = sc.childNodes[so]; let t = firstTextDescendant(child) || nextTextNodeGlobal(child); if (!t) return null; sc = t; so = 0; } else { const prev = sc.childNodes[so - 1]; let t = lastTextDescendant(prev) || prevTextNodeGlobal(sc); if (!t) return null; sc = t; so = sc.nodeValue.length; } } else if (!isText(sc)) { const t = nextTextNodeGlobal(sc) || prevTextNodeGlobal(sc); if (!t) return null; sc = t; so = 0; } if (isElement(ec)) { if (eo > 0) { const child = ec.childNodes[eo - 1]; let t = lastTextDescendant(child) || prevTextNodeGlobal(ec); if (!t) return null; ec = t; eo = ec.nodeValue.length; } else { const child = ec.childNodes[0]; let t = firstTextDescendant(child) || nextTextNodeGlobal(ec); if (!t) return null; ec = t; eo = 0; } } else if (!isText(ec)) { const t = prevTextNodeGlobal(ec) || nextTextNodeGlobal(ec); if (!t) return null; ec = t; eo = ec.nodeValue.length; } return { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo }; }

function computeAbsoluteOffsets(range) { const norm = normalizeRangeToTextNodes(range); if (!norm) return { start: null, end: null }; let counter = 0, startAbs = null, endAbs = null; const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (walker.nextNode()) { const node = walker.currentNode, len = node.nodeValue.length; if (node === norm.startContainer && startAbs === null) { startAbs = counter + norm.startOffset; } if (node === norm.endContainer && endAbs === null) { endAbs = counter + norm.endOffset; } counter += len; if (startAbs !== null && endAbs !== null) break; } return { start: startAbs, end: endAbs }; }

function surroundRange(range, className, id) { const span = document.createElement("span"); span.className = className; if (id) span.dataset.highlightId = id; try { range.surroundContents(span); } catch { const frag = range.extractContents(); span.appendChild(frag); range.insertNode(span); } }

// ====================== Selection to highlight ======================
document.addEventListener("mouseup", () => { setTimeout(() => { const sel = window.getSelection(); if (!sel || sel.rangeCount === 0) return; const range = sel.getRangeAt(0); const text = sel.toString(); if (!text) return; const norm = normalizeRangeToTextNodes(range); if (!norm || !isText(norm.startContainer) || !isText(norm.endContainer)) return; const ctx = norm.startContainer.nodeValue || ""; const prefix = ctx.slice(Math.max(0, norm.startOffset - 15), norm.startOffset); const suffix = ctx.slice(norm.endOffset, norm.endOffset + 15); const pos = computeAbsoluteOffsets(range); if (pos.start == null || pos.end == null || pos.start === pos.end) return; const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now() + Math.random()); const payload = { type: "highlight", id, url: location.href, text, start: { xpath: getXPath(norm.startContainer), offset: norm.startOffset }, end: { xpath: getXPath(norm.endContainer), offset: norm.endOffset }, quote: { prefix, exact: text, suffix }, position: pos }; socket.send(JSON.stringify(payload)); myHighlights.push(id); const local = range.cloneRange(); surroundRange(local, "my-highlight", id); sel.removeAllRanges(); }, 30); });

// ====================== Delete / Undo ======================
function removeHighlightById(id) { let removed = 0; let spans = document.querySelectorAll(`[data-highlight-id="${id}"]`); while (spans.length > 0) { spans.forEach(span => { const parent = span.parentNode; if (!parent) return; while (span.firstChild) parent.insertBefore(span.firstChild, span); parent.removeChild(span); removed++; }); spans = document.querySelectorAll(`[data-highlight-id="${id}"]`); } if (removed > 0) { console.log(`🗑️ Fully removed ${removed} span(s) for highlight:`, id); } }
document.addEventListener("contextmenu", (e) => { const span = e.target.closest(".my-highlight"); if (span && span.dataset.highlightId) { e.preventDefault(); if (confirm("Delete this highlight?")) { const id = span.dataset.highlightId; removeHighlightById(id); socket.send(JSON.stringify({ type: "delete", id, url: location.href })); } } });
document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "z") { const lastId = myHighlights.pop(); if (lastId) { removeHighlightById(lastId); socket.send(JSON.stringify({ type: "delete", id: lastId, url: location.href })); } } });

// ====================== Apply Remote ======================
function applyRemoteHighlight({ id, text, start, end, quote, position }) { if (!id) return; removeHighlightById(id); let applied = false; const sb = resolveBoundary(start), eb = resolveBoundary(end); if (sb && eb) { const r = document.createRange(); r.setStart(sb.node, sb.offset); r.setEnd(eb.node, eb.offset); if (r.toString() === text) { surroundRange(r, "my-highlight", id); applied = true; } } if (!applied && position && typeof position.start === "number" && typeof position.end === "number") { let counter = 0; const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (walker.nextNode()) { const node = walker.currentNode, len = node.nodeValue.length, next = counter + len; if (position.start >= counter && position.end <= next) { const r = document.createRange(); r.setStart(node, Math.max(0, Math.min(position.start - counter, len))); r.setEnd(node, Math.max(0, Math.min(position.end - counter, len))); surroundRange(r, "my-highlight textpos", id); applied = true; break; } counter = next; } } if (!applied && quote && quote.exact) { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (walker.nextNode()) { const node = walker.currentNode; let idx = node.nodeValue.indexOf(quote.exact); while (idx !== -1) { const r = document.createRange(); r.setStart(node, idx); r.setEnd(node, idx + quote.exact.length); surroundRange(r, "my-highlight textquote", id); applied = true; break; } if (applied) break; } } if (!applied) console.warn("⚠️ Could not apply remote highlight:", id, text); }
