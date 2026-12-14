const alwaysOn = document.getElementById("alwaysOn");
const autoFillOnAts = document.getElementById("autoFillOnAts");
const apiBase = document.getElementById("apiBase");
const save = document.getElementById("save");
const sync = document.getElementById("sync");
const reinject = document.getElementById("reinject");
const status = document.getElementById("status");

chrome.storage.sync.get(["alwaysOn", "apiBase", "autoFillOnAts"], (data) => {
  alwaysOn.checked = data.alwaysOn !== false;
  autoFillOnAts.checked = data.autoFillOnAts !== false;
  apiBase.value = data.apiBase || "https://auto-6myx.onrender.com";
});

save.addEventListener("click", () => {
  chrome.storage.sync.set({
    alwaysOn: alwaysOn.checked,
    autoFillOnAts: autoFillOnAts.checked,
    apiBase:
      (apiBase.value || "").trim().replace(/\/$/, "") || "https://auto-6myx.onrender.com",
  });
  status.textContent = "Saved";
  setTimeout(() => {
    status.textContent = "";
  }, 1200);
});

sync.addEventListener("click", () => {
  status.textContent = "Syncing…";
  chrome.runtime.sendMessage({ type: "sync-profile" }, (res) => {
    if (res?.error) status.textContent = res.error;
    else status.textContent = `Synced ${res?.profile?.full_name || "profile"}`;
  });
});

reinject.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  status.textContent = "Injecting…";
  try {
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id, allFrames: true },
      files: ["content.css"],
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["selectBridge.js"],
      world: "MAIN",
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["autofill.js", "content.js"],
    });
    chrome.tabs.sendMessage(tab.id, { type: "ap-force-show" });
    status.textContent = "Injected into all frames";
  } catch (err) {
    status.textContent = String(err);
  }
});
