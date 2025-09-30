let lastSelectionText = "";

document.addEventListener("selectionchange", () => {
  const selection = window.getSelection();
  if (selection) {
    lastSelectionText = selection.toString();
  }
});

document.addEventListener("mouseup", () => {
  setTimeout(() => {
    const selection = window.getSelection();
    const text = selection ? selection.toString() : "";

    console.log("Raw selection after timeout:", JSON.stringify(text));

    if (text.length > 0) {
      const range = selection.getRangeAt(0).cloneRange();

      console.log("Applying local highlight:", text);
      applyHighlight(range);

      chrome.runtime.sendMessage({
        type: "new-highlight",
        highlight: { text, url: location.href }
      });

      selection.removeAllRanges(); // clear blue selection
    } else {
      console.warn("⚠️ No text found at mouseup, using lastSelectionText:", lastSelectionText);
    }
  }, 50); // small delay to let selection register
});

function applyHighlight(range) {
  const span = document.createElement("span");
  span.className = "my-highlight";
  span.textContent = range.toString();
  range.deleteContents();
  range.insertNode(span);
}

// Listen for highlights coming from background
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "remote-highlight") {
    const { highlight } = msg;
    console.log("🔥 Remote message received in content.js:", highlight);

    const text = highlight.text;
    if (!text) {
      console.warn("⚠️ Remote highlight text empty");
      return;
    }

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let applied = false;

    while (walker.nextNode()) {
      const node = walker.currentNode;
      const idx = node.nodeValue.indexOf(text);
      if (idx !== -1) {
        console.log("👉 Found text node match:", node.nodeValue);

        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + text.length);

        const span = document.createElement("span");
        span.className = "my-highlight";
        range.surroundContents(span);

        console.log("✅ Remote highlight applied");
        applied = true;
        break;
      }
    }

    if (!applied) {
      console.warn("⚠️ Could not find text in DOM for highlight:", text);
    }
  }
});
