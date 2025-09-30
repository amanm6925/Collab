// server.js
const { WebSocketServer } = require("ws");

const PORT = 8080;
const wss = new WebSocketServer({ port: PORT });

console.log(`✅ WebSocket server running on ws://localhost:${PORT}`);

wss.on("connection", (ws) => {
  console.log("New client connected");
    console.log("New client connected. Total:", wss.clients.size);

  ws.on("message", (message) => {
    console.log("Received:", message.toString());

    // Broadcast to *all* clients except sender
    wss.clients.forEach((client) => {
        wss.clients.forEach((client) => {
            if (client.readyState === 1) {
                client.send(message.toString());
            }
        });

    //   if (client !== ws && client.readyState === 1) {
    //     console.log("Broadcasting to another client");
    //     client.send(message.toString());
    //   }
    });
  });

  ws.on("close", () => {
    console.log("Client disconnected");
  });
});
