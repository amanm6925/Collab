// loadtest.js
import WebSocket from "ws";
import * as Y from "yjs";

const SERVER_URL = "ws://localhost:8080";

// ----- Config -----
const NUM_CLIENTS = 500;
const NUM_ROOMS = 20;
const NUM_PAGES_PER_ROOM = 5;
const MAX_HIGHLIGHTS_PER_CLIENT = 20; // cap per client
const SEND_INTERVAL_MS = [2000, 5000]; // 2–5 seconds
// -------------------

function pickRoomPage(i) {
  const roomId = "room-" + (i % NUM_ROOMS);
  const pageId = "page-" + (Math.floor(i / NUM_ROOMS) % NUM_PAGES_PER_ROOM);
  return { roomId, pageId };
}

function makeFakeUpdate(ydoc) {
  const id = "hl-" + Math.floor(Math.random() * 100000);
  const text = "hello-" + Math.floor(Math.random() * 100);
  const yHighlights = ydoc.getMap("highlights");

  ydoc.transact(() => {
    const yH = new Y.Map();
    yH.set("id", id);
    yH.set("text", text);
    yH.set("createdAt", Date.now());
    yHighlights.set(id, yH);
  });

  return Y.encodeStateAsUpdate(ydoc);
}

const clients = [];

for (let i = 0; i < NUM_CLIENTS; i++) {
  const ws = new WebSocket(SERVER_URL);
  const ydoc = new Y.Doc();
  const { roomId, pageId } = pickRoomPage(i);
  let sentCount = 0;

  ws.on("open", () => {
    ws.send(JSON.stringify({ type: "join", roomId, pageId }));

    // schedule sending updates until MAX_HIGHLIGHTS_PER_CLIENT
    const interval = setInterval(() => {
      if (sentCount >= MAX_HIGHLIGHTS_PER_CLIENT) {
        clearInterval(interval);
        return;
      }

      const update = makeFakeUpdate(ydoc);
      const sentAt = Date.now();

      ws.send(JSON.stringify({
        type: "y-update",
        roomId,
        pageId,
        update: Array.from(update),
        sentAt,
        clientId: i
      }));

      sentCount++;
    }, SEND_INTERVAL_MS[0] + Math.random() * (SEND_INTERVAL_MS[1] - SEND_INTERVAL_MS[0]));
  });

  ws.on("message", (raw) => {
    const data = JSON.parse(raw.toString());

    if (data.type === "y-update") {
      const update = new Uint8Array(data.update);
      Y.applyUpdate(ydoc, update);

      // latency measurement: only for messages this client sent
      if (data.sentAt && data.clientId === i) {
        const latency = Date.now() - data.sentAt;
        console.log(`[Client ${i}] roundtrip latency: ${latency} ms`);
      }
    }

    if (data.type === "y-sync") {
      const update = new Uint8Array(data.update);
      Y.applyUpdate(ydoc, update);
    }
  });

  ws.on("error", (err) => {
    console.error(`[Client ${i}] error`, err.message);
  });

  clients.push(ws);
}

console.log(`🚀 Spawned ${NUM_CLIENTS} clients across ${NUM_ROOMS} rooms × ${NUM_PAGES_PER_ROOM} pages`);
