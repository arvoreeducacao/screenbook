const SEEN = "screenbook.whats-new";
const dialog = document.getElementById("whats-new");

function seenHere() {
  try {
    return Boolean(localStorage.getItem(SEEN));
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN, "1");
  } catch {}
  fetch("/api/whats-new", { method: "POST", keepalive: true }).catch(() => {});
}

function show() {
  if (document.hidden) return;
  document.removeEventListener("visibilitychange", show);
  if (seenHere()) {
    dialog.remove();
    markSeen();
    return;
  }
  dialog.showModal();
  dialog.focus();
  markSeen();
}

if (dialog) {
  document.getElementById("whats-new-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.addEventListener("visibilitychange", show);
  show();
}
