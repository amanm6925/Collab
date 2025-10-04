// server.js
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import admin from "firebase-admin";
import fs from "fs";

// --- Firestore Init ---
admin.initializeApp({
  credential: admin.credential.cert(
    JSON.parse(fs.readFileSync("./serviceAccountKey.json", "utf8"))
  )
});
const db = admin.firestore();

// --- Memory storage ---
const rooms = new Map();   // {roomId::pageId -> Set<WebSocket>}
const ydocs = new Map();   // {roomId::pageId -> Y.Doc}
const saveTimers = new Map();

// --- Helpers ---
function roomKey(roomId, pageId) {
  return `${roomId}::${pageId}`;
}

function getYDoc(roomId, pageId) {
  const key = roomKey(roomId, pageId);
  if (!ydocs.has(key)) {
    const ydoc = new Y.Doc();

    // 🔹 Try to load snapshot from Firestore
    loadSnapshot(roomId, pageId, ydoc);

    // 🔹 Listen for updates -> schedule snapshot
    ydoc.on("update", () => {
      scheduleSnapshot(roomId, pageId, ydoc);
    });

    ydocs.set(key, ydoc);
  }
  return ydocs.get(key);
}

async function loadSnapshot(roomId, pageId, ydoc) {
  const snapRef = db.collection("rooms")
    .doc(roomId)
    .collection("pages")
    .doc(pageId);

  const doc = await snapRef.get();
  if (doc.exists) {
    const data = doc.data();
    if (data?.snapshot) {
      const update = Buffer.from(data.snapshot, "base64");
      Y.applyUpdate(ydoc, update);
      console.log(`✅ Loaded snapshot for ${roomId}/${pageId}`);
    }
  }
}

function scheduleSnapshot(roomId, pageId, ydoc) {
  const key = roomKey(roomId, pageId);

  if (saveTimers.has(key)) clearTimeout(saveTimers.get(key));
  saveTimers.set(key, setTimeout(() => saveSnapshot(roomId, pageId, ydoc), 5000)); // every 5s
}

async function saveSnapshot(roomId, pageId, ydoc) {
  const update = Y.encodeStateAsUpdate(ydoc);
  const base64 = Buffer.from(update).toString("base64");

  await db.collection("rooms")
    .doc(roomId)
    .collection("pages")
    .doc(pageId)
    .set({
      snapshot: base64,
      updatedAt: Date.now(),
    }, { merge: true });

  console.log(`💾 Saved snapshot for ${roomId}/${pageId}`);
}

// --- WebSocket server ---
const PORT = process.env.PORT || 8080;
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

    if (msg.type === "join" && msg.roomId && msg.pageId) {
      const ydoc = getYDoc(msg.roomId, msg.pageId);

      const state = Y.encodeStateAsUpdate(ydoc);
      ws.send(JSON.stringify({ type: "y-sync", update: Array.from(state) }));

      if (!ws.roomKey) {
        const key = roomKey(msg.roomId, msg.pageId);
        ws.roomKey = key;
        if (!rooms.has(key)) rooms.set(key, new Set());
        rooms.get(key).add(ws);
      }

      return;
    }

    if (msg.type === "y-update" && msg.roomId && msg.pageId && msg.update) {
      const ydoc = getYDoc(msg.roomId, msg.pageId);
      const update = new Uint8Array(msg.update);
      Y.applyUpdate(ydoc, update);

      const key = roomKey(msg.roomId, msg.pageId);
      const set = rooms.get(key) || new Set();

      const payload = JSON.stringify({
        type: "y-update",
        update: msg.update,
        sentAt: msg.sentAt || null,     // ✅ pass through latency timestamp
        clientId: msg.clientId || null, // ✅ pass through client id
      });

      for (const client of set) {
        if (client.readyState === 1) {
          client.send(payload);
        }
      }
      return;
    }

  });

  ws.on("close", () => {
    if (ws.roomKey && rooms.has(ws.roomKey)) {
      rooms.get(ws.roomKey).delete(ws);
    }
    console.log("Client disconnected");
  });
});
