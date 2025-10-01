// server.js (Node 18+, CommonJS)
const { WebSocketServer } = require("ws");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = 8080;
const DB_FILE = path.join(__dirname, "data.json");

// --- persistence ---
let db = { rooms: {} };
function loadDB() {
  try {
    if (fs.existsSync(DB_FILE)) {
      db = JSON.parse(fs.readFileSync(DB_FILE, "utf-8"));
    }
  } catch (e) { console.error("Failed to load DB:", e); }
}
function saveDB() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (e) { console.error("Failed to save DB:", e); }
}

// canonicalize URL -> room id (strip hash; normalize search param order)
function roomIdFromUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = "";
    // Sort search params for stable room IDs
    const params = [...u.searchParams.entries()].sort(([a],[b]) => a.localeCompare(b));
    u.search = params.length ? "?" + new URLSearchParams(params).toString() : "";
    return u.origin + u.pathname + u.search;
  } catch {
    return raw || "unknown";
  }
}

// live connections per room
const rooms = new Map(); // roomId -> Set<ws>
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

// boot
loadDB();
const wss = new WebSocketServer({ port: PORT });
console.log(`✅ WS server on ws://localhost:${PORT}`);

wss.on("connection", (ws) => {
  console.log("Client connected");

  ws.on("message", (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); }
    catch { console.warn("Ignoring non-JSON message"); return; }

    // 1) JOIN
    if (msg.type === "join" && msg.url) {
      const roomId = roomIdFromUrl(msg.url);
      joinRoom(ws, roomId);
      if (!db.rooms[roomId]) db.rooms[roomId] = { highlights: [] };
      ws.send(JSON.stringify({
        type: "sync",
        roomId,
        highlights: db.rooms[roomId].highlights
      }));
      console.log(`➡️  Sync to ${roomId} (${db.rooms[roomId].highlights.length})`);
      return;
    }

    // 2) HIGHLIGHT (preserve client id if provided)
    if (msg.type === "highlight" && msg.url) {
      const roomId = roomIdFromUrl(msg.url);
      if (!db.rooms[roomId]) db.rooms[roomId] = { highlights: [] };

      const { text, start, end, quote, position } = msg;
      if (!text || !position || typeof position.start !== "number" || typeof position.end !== "number") {
        console.warn("Invalid highlight payload, ignoring");
        return;
      }

      const id = msg.id || crypto.randomUUID(); // 🔑 preserve incoming id
      const record = {
        id,
        createdAt: Date.now(),
        url: msg.url,
        text,
        start,
        end,
        quote: quote || null,
        position
      };

      // Optional: de-duplicate if same id already exists
      db.rooms[roomId].highlights = db.rooms[roomId].highlights.filter(h => h.id !== id);
      db.rooms[roomId].highlights.push(record);
      saveDB();

      broadcastToRoom(roomId, { type: "highlight", ...record });
      console.log(`🟨 Highlight ${id} saved & broadcast in ${roomId}`);
      return;
    }

    // 3) DELETE
    if (msg.type === "delete" && msg.id && msg.url) {
      const roomId = roomIdFromUrl(msg.url);
      if (db.rooms[roomId]) {
        const before = db.rooms[roomId].highlights.length;
        db.rooms[roomId].highlights = db.rooms[roomId].highlights.filter(h => h.id !== msg.id);
        const after = db.rooms[roomId].highlights.length;
        if (before !== after) {
          saveDB();
          console.log(`🗑️ Deleted ${msg.id} in ${roomId}`);
        } else {
          console.log(`ℹ️ Delete id not found in ${roomId}: ${msg.id}`);
        }
      }
      broadcastToRoom(roomId, { type: "delete", id: msg.id });
      return;
    }

    // Add comment
    if (msg.type === "comment" && msg.highlightId && msg.text) {
      const roomId = roomIdFromUrl(msg.url);
      const comment = {
        id: msg.id || crypto.randomUUID(),
        highlightId: msg.highlightId,
        authorId: msg.authorId || "anon",
        text: msg.text,
        createdAt: Date.now()
      };

      const room = db.rooms[roomId];
      if (!room) return;

      const h = room.highlights.find(h => h.id === msg.highlightId);
      if (h) {
        if (!h.comments) h.comments = [];
        h.comments.push(comment);
        saveDB();
        broadcastToRoom(roomId, { type: "comment", highlightId: h.id, comment });
      }
      return;
    }

    // Reaction
    if (msg.type === "reaction" && msg.highlightId && msg.emoji && msg.userId) {
      const roomId = roomIdFromUrl(msg.url);
      const room = db.rooms[roomId];
      if (!room) return;

      const h = room.highlights.find(h => h.id === msg.highlightId);
      if (h) {
        if (!h.reactions) h.reactions = {};
        if (!h.reactions[msg.emoji]) h.reactions[msg.emoji] = [];

        if (msg.action === "add" && !h.reactions[msg.emoji].includes(msg.userId)) {
          h.reactions[msg.emoji].push(msg.userId);
        }
        if (msg.action === "remove") {
          h.reactions[msg.emoji] = h.reactions[msg.emoji].filter(u => u !== msg.userId);
        }
        saveDB();
        broadcastToRoom(roomId, { type: "reaction", highlightId: h.id, emoji: msg.emoji, userId: msg.userId, action: msg.action });
      }
      return;
    }

  });

  ws.on("close", () => {
    leaveRoom(ws);
    console.log("Client disconnected");
  });
});
