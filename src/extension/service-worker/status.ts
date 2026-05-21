export function broadcastStatus(status) {
  // Notify all connected popups
  chrome.runtime.sendMessage({ type: 'status', ...status }).catch(() => {
    // Popup may not be open
  });
}
