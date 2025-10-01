// server.js (Node 18+, CommonJS)
const { WebSocketServer } = require("ws");
const { Firestore } = require("@google-cloud/firestore");
const crypto = require("crypto");

const PORT = process.env.PORT || 8080;

// ---------- Firestore init ----------
const db = new Firestore({
  keyFilename: "/home/aman/keys/fb-sa.json", // 🔑 path to your service account JSON
});

// ---------- Rooms (live WS sets) ----------
const rooms = new Map(); // roomId (canonicalUrl) -> Set<ws>
const presenceState = new Map(); // roomId -> Map<userId, ts>

// --- Canonical URL + Safe Firestore ID ---
function canonicalizeUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = "";
    const params = [...u.searchParams.entries()].sort(([a], [b]) =>
      a.localeCompare(b)
    );
    u.search = params.length ? "?" + new URLSearchParams(params).toString() : "";
    return u.origin + u.pathname + u.search;
  } catch {
    return raw || "unknown";
  }
}
function safeRoomId(url) {
  return crypto.createHash("sha256").update(url).digest("hex");
}

// --- Room membership in-memory ---
function joinRoom(ws, roomId) {
  ws.roomId = roomId;
  if (!rooms.has(roomId)) rooms.set(roomId, new Set());
  rooms.get(roomId).add(ws);
}
function leaveRoom(ws) {
  if (!ws.roomId) return;
  const set = rooms.get(ws.roomId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) rooms.delete(ws.roomId);
  }
  ws.roomId = null;
}
function broadcastToRoom(roomId, payload) {
  const set = rooms.get(roomId);
  if (!set) return;
  const data = JSON.stringify(payload);
  for (const client of set) {
    if (client.readyState === 1) client.send(data);
  }
}

// ---------- Firestore helpers ----------
async function ensureRoomMeta(roomId, url) {
  const safeId = safeRoomId(roomId);
  const ref = db.collection("rooms").doc(safeId);
  const snap = await ref.get();
  if (!snap.exists) {
    await ref.set({ canonicalUrl: url, createdAt: Date.now() }, { merge: true });
  }
}

async function fetchHighlights(roomId) {
  const safeId = safeRoomId(roomId);
  const q = await db.collection("rooms").doc(safeId).collection("highlights").get();
  return q.docs.map((d) => d.data());
}

async function fetchComments(roomId) {
  const safeId = safeRoomId(roomId);
  const q = await db.collection("rooms").doc(safeId).collection("comments").get();
  return q.docs.map((d) => d.data());
}

async function saveHighlight(roomId, record) {
  const safeId = safeRoomId(roomId);
  const ref = db.collection("rooms").doc(safeId).collection("highlights").doc(record.id);
  await ref.set(record, { merge: true });
}

async function deleteHighlight(roomId, highlightId) {
  const safeId = safeRoomId(roomId);
  await db.collection("rooms").doc(safeId).collection("highlights").doc(highlightId).delete();
}

async function addComment(roomId, comment) {
  const safeId = safeRoomId(roomId);
  const ref = db.collection("rooms").doc(safeId).collection("comments").doc(comment.id);
  await ref.set(comment, { merge: true });
}

async function updateReaction(roomId, highlightId, emoji, userId, action) {
  const safeId = safeRoomId(roomId);
  const ref = db.collection("rooms").doc(safeId).collection("highlights").doc(highlightId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const data = snap.data();
    const reactions = data.reactions || {};
    const arr = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
    if (action === "add" && !arr.includes(userId)) arr.push(userId);
    if (action === "remove") {
      const idx = arr.indexOf(userId);
      if (idx !== -1) arr.splice(idx, 1);
    }
    reactions[emoji] = arr;
    tx.set(ref, { reactions }, { merge: true });
  });
}

// ---------- Presence helpers ----------
function broadcastPresence(roomId) {
  const users = [...(presenceState.get(roomId)?.keys() || [])];
  broadcastToRoom(roomId, { type: "presence-state", users });
}

// ---------- WebSocket server ----------
const wss = new WebSocketServer({ port: PORT });
console.log(`✅ WS server running at ws://localhost:${PORT}`);

wss.on("connection", (ws) => {
  console.log("Client connected");

  ws.on("message", async (buf) => {
    let msg;
    try {
      msg = JSON.parse(buf.toString());
    } catch {
      console.warn("Ignoring non-JSON message");
      return;
    }

    // JOIN
    if (msg.type === "join" && msg.url) {
      const canon = canonicalizeUrl(msg.url);
      joinRoom(ws, canon);
      await ensureRoomMeta(canon, msg.url);

      // fetch highlights + comments
      const highlights = await fetchHighlights(canon);
      const comments = await fetchComments(canon);

      // attach comments into highlights
      const commentsByHighlight = {};
      for (const c of comments) {
        if (!commentsByHighlight[c.highlightId]) commentsByHighlight[c.highlightId] = [];
        commentsByHighlight[c.highlightId].push(c);
      }
      const enrichedHighlights = highlights.map((h) => ({
        ...h,
        comments: commentsByHighlight[h.id] || [],
      }));

      ws.send(JSON.stringify({ type: "sync", roomId: canon, highlights: enrichedHighlights }));
      console.log(`➡️ Sync to ${canon} (${enrichedHighlights.length} highlights)`);
      return;
    }

    // HIGHLIGHT
    if (msg.type === "highlight" && msg.url) {
      const canon = canonicalizeUrl(msg.url);
      await ensureRoomMeta(canon, msg.url);

      const { text, start, end, quote, position } = msg;
      if (!text || !position || typeof position.start !== "number" || typeof position.end !== "number") {
        console.warn("Invalid highlight payload, ignoring");
        return;
      }

      const id = msg.id || crypto.randomUUID();
      const record = {
        id,
        createdAt: Date.now(),
        url: msg.url,
        text,
        start,
        end,
        quote: quote || null,
        position,
      };

      await saveHighlight(canon, record);
      broadcastToRoom(canon, { type: "highlight", ...record });
      console.log(`🟨 Highlight ${id} saved & broadcast in ${canon}`);
      return;
    }

    // DELETE
    if (msg.type === "delete" && msg.id && msg.url) {
      const canon = canonicalizeUrl(msg.url);
      await deleteHighlight(canon, msg.id);
      broadcastToRoom(canon, { type: "delete", id: msg.id });
      console.log(`🗑️ Deleted ${msg.id} in ${canon}`);
      return;
    }

    // COMMENT
    if (msg.type === "comment" && msg.highlightId && msg.text) {
      const canon = canonicalizeUrl(msg.url);
      const comment = {
        id: msg.id || crypto.randomUUID(),
        highlightId: msg.highlightId,
        authorId: msg.authorId || "anon",
        text: msg.text,
        createdAt: Date.now(),
      };
      await addComment(canon, comment);
      broadcastToRoom(canon, { type: "comment", highlightId: comment.highlightId, comment });
      console.log(`💬 Comment added on ${comment.highlightId}`);
      return;
    }

    // REACTION
    if (msg.type === "reaction" && msg.highlightId && msg.emoji && msg.userId) {
      const canon = canonicalizeUrl(msg.url);
      await updateReaction(canon, msg.highlightId, msg.emoji, msg.userId, msg.action);
      broadcastToRoom(canon, {
        type: "reaction",
        highlightId: msg.highlightId,
        emoji: msg.emoji,
        userId: msg.userId,
        action: msg.action,
      });
      console.log(`✨ Reaction ${msg.emoji} ${msg.action} by ${msg.userId}`);
      return;
    }

    // PRESENCE
    if (msg.type === "presence" && msg.url && msg.userId) {
      const canon = canonicalizeUrl(msg.url);
      if (!presenceState.has(canon)) presenceState.set(canon, new Map());
      presenceState.get(canon).set(msg.userId, Date.now());
      broadcastPresence(canon);
      return;
    }
  });

  ws.on("close", () => {
    leaveRoom(ws);
    if (ws.roomId && presenceState.has(ws.roomId) && ws.userId) {
      presenceState.get(ws.roomId).delete(ws.userId);
      broadcastPresence(ws.roomId);
    }
    console.log("Client disconnected");
  });
});
