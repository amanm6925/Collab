// loadtest.js
import WebSocket from "ws";
import * as Y from "yjs";

const SERVER_URL = "ws://localhost:8080";
const ROOM_ID = "load-test-room";
const PAGE_ID = "test-page-1";
const NUM_CLIENTS = 20; // start small, scale up
const clients = [];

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

for (let i = 0; i < NUM_CLIENTS; i++) {
  const ws = new WebSocket(SERVER_URL);
  const ydoc = new Y.Doc();

  // keep track of sent updates → timestamp
  const pending = new Map();

  ws.on("open", () => {
    ws.send(JSON.stringify({ type: "join", roomId: ROOM_ID, pageId: PAGE_ID }));

    setInterval(() => {
      const update = makeFakeUpdate(ydoc);
      const msg = {
        type: "y-update",
        roomId: ROOM_ID,
        pageId: PAGE_ID,
        update: Array.from(update),
        sentAt: Date.now(), // attach timestamp
        clientId: i,
      };
      ws.send(JSON.stringify(msg));
      pending.set(msg.sentAt, msg);
    }, 2000 + Math.random() * 3000);
  });

  ws.on("message", (raw) => {
    const data = JSON.parse(raw.toString());

    if (data.type === "y-update") {
      const update = new Uint8Array(data.update);
      Y.applyUpdate(ydoc, update);

      // measure latency if this update originated here
      if (data.sentAt && pending.has(data.sentAt)) {
        const latency = Date.now() - data.sentAt;
        console.log(`[Client ${i}] Roundtrip latency: ${latency} ms`);
        pending.delete(data.sentAt);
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

console.log(`🚀 Spawned ${NUM_CLIENTS} fake clients`);
