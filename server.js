// server.js (Node 18+, CommonJS)
const { WebSocketServer } = require("ws");
const crypto = require("crypto");
const Y = require("yjs");

const PORT = process.env.PORT || 8080;

// ---------- Live rooms ----------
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
function broadcastToRoom(roomId, payload, except) {
  const set = rooms.get(roomId);
  if (!set) return;
  const data = JSON.stringify(payload);
  for (const client of set) {
    if (client !== except && client.readyState === 1) client.send(data);
  }
}

// ---------- Yjs Docs per room ----------
const ydocs = new Map(); // roomId -> Y.Doc
function getYDoc(roomId) {
  if (!ydocs.has(roomId)) {
    const ydoc = new Y.Doc();
    ydocs.set(roomId, ydoc);
  }
  return ydocs.get(roomId);
}

function roomIdFromUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = "";
    const params = [...u.searchParams.entries()].sort(([a], [b]) =>
      a.localeCompare(b)
    );
    u.search = params.length
      ? "?" + new URLSearchParams(params).toString()
      : "";
    return u.origin + u.pathname + u.search;
  } catch {
    return raw || "unknown";
  }
}

// ---------- WebSocket server ----------
const wss = new WebSocketServer({ port: PORT });
console.log(`✅ WS server running at ws://localhost:${PORT}`);

wss.on("connection", (ws) => {
  console.log("Client connected");

  ws.on("message", (buf) => {
    let msg;
    try {
      msg = JSON.parse(buf.toString());
    } catch {
      console.warn("Ignoring non-JSON message");
      return;
    }

    // JOIN: add to room + send snapshot
    if (msg.type === "join" && msg.url) {
      const roomId = roomIdFromUrl(msg.url);
      joinRoom(ws, roomId);
      const ydoc = getYDoc(roomId);

      const state = Y.encodeStateAsUpdate(ydoc);
      ws.send(
        JSON.stringify({
          type: "y-sync",
          update: Array.from(state),
        })
      );
      console.log(`➡️ Sync state sent to new client in ${roomId}`);
      return;
    }

    // Y-UPDATE: apply to room doc + broadcast
    if (msg.type === "y-update" && msg.url && msg.update) {
      const roomId = roomIdFromUrl(msg.url);
      const ydoc = getYDoc(roomId);

      const update = new Uint8Array(msg.update);
      Y.applyUpdate(ydoc, update);

      broadcastToRoom(roomId, { type: "y-update", update: msg.update }, ws);
      return;
    }

    // Presence (lightweight, not persisted)
    if (msg.type === "presence" && msg.url && msg.userId) {
      const roomId = roomIdFromUrl(msg.url);
      const users = Array.from((rooms.get(roomId) || new Set()))
        .map((c) => c.userId)
        .filter(Boolean);

      ws.userId = msg.userId;
      broadcastToRoom(roomId, { type: "presence-state", users });
    }
  });

  ws.on("close", () => {
    leaveRoom(ws);
    console.log("Client disconnected");
  });
});
