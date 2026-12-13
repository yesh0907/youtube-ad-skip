const toggle = document.querySelector("input");
chrome.storage.local.get("automatic").then(settings => {
  toggle.checked = !!settings.automatic;
  toggle.disabled = false;
});
toggle.addEventListener("change", () => {
  chrome.storage.local.set({ automatic: toggle.checked });
});

chrome.tabs.query({ active: true, currentWindow: true })
  .then(([tab]) => chrome.tabs.sendMessage(tab.id, { type: "status" }))
  .catch(() => "Open or refresh a YouTube video to get started.")
  .then(status => { document.querySelector("p").textContent = status; });
