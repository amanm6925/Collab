// Highlight selected text and store in localStorage

function saveHighlight(text, range) {
  const highlights = JSON.parse(localStorage.getItem("highlights") || "[]");
  highlights.push({ text, timestamp: Date.now() });
  localStorage.setItem("highlights", JSON.stringify(highlights));
}

function applyHighlight(range) {
  const span = document.createElement("span");
  span.className = "my-highlight";
  span.textContent = range.toString();
  range.deleteContents();
  range.insertNode(span);
}

document.addEventListener("mouseup", () => {
  const selection = window.getSelection();
  if (selection && selection.toString().length > 0) {
    const range = selection.getRangeAt(0).cloneRange();
    applyHighlight(range);
    saveHighlight(selection.toString(), range);
    selection.removeAllRanges();
  }
});

// On page load, reapply saved highlights
window.addEventListener("load", () => {
  const highlights = JSON.parse(localStorage.getItem("highlights") || "[]");
  for (const h of highlights) {
    // Simple: just search and replace text occurrences
    const bodyHTML = document.body.innerHTML;
    document.body.innerHTML = bodyHTML.replace(
      h.text,
      `<span class="my-highlight">${h.text}</span>`
    );
  }
});
