let socket;

function connect() {
  socket = new WebSocket("ws://localhost:8080");

  socket.onopen = () => console.log("🔌 Connected to server");
  socket.onclose = () => {
    console.log("❌ Disconnected. Reconnecting in 2s...");
    setTimeout(connect, 2000);
  };

  socket.onmessage = (event) => {
    console.log("Message from server:", event.data);
    const data = JSON.parse(event.data);

    // Forward to content scripts
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach((tab) => {
        chrome.tabs.sendMessage(
          tab.id,
          { type: "remote-highlight", highlight: data },
          (response) => {
            if (chrome.runtime.lastError) {
              console.warn("⚠️ Could not send message to tab:", tab.id, chrome.runtime.lastError.message);
            } else {
              console.log("✅ Sent highlight to tab:", tab.id, response);
            }
          }
        );
      });
    });
  };
}

connect();

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === "new-highlight" && socket.readyState === 1) {
    console.log("Forwarding highlight to server:", msg.highlight);
    socket.send(JSON.stringify(msg.highlight));
  }
});
