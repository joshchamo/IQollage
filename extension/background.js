// background.js

// Allow users to open the side panel by clicking on the action toolbar icon
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error) => console.error(error));

// Setup Context Menu for Images
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "segment-image",
    title: "Segment with Web Scissor",
    contexts: ["image"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "segment-image") {
    // Inject a script to show the scissor UI
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectScissorUI,
      args: [info.srcUrl, "segment"]
    }).catch(err => console.warn("Injection error:", err));
  }
});

// This function gets injected directly into the page for Segmentation
function injectScissorUI(imgSrc) {
  // If moodboard is open, we shouldn't open segmentation without user triggering context menu, 
  // but if they do, we can remove moodboard.
  const mb = document.getElementById("web-moodboard-iframe");
  if (mb) mb.remove();

  const existing = document.getElementById("web-scissor-iframe");
  if (existing) return;

  const iframe = document.createElement("iframe");
  iframe.id = "web-scissor-iframe";
  
  Object.assign(iframe.style, {
    position: "fixed",
    top: "0",
    left: "0",
    width: "100vw",
    height: "100vh",
    border: "none",
    zIndex: "2147483647",
    background: "rgba(0, 0, 0, 0.8)",
    backdropFilter: "blur(5px)",
    display: "block"
  });
  
  const params = new URLSearchParams({ img: imgSrc || '' });
  iframe.src = chrome.runtime.getURL("scissor.html?" + params.toString());
  
  document.body.appendChild(iframe);
  
  const listener = (e) => {
    if (e.data && e.data.action === "close-web-scissor") {
      const f = document.getElementById("web-scissor-iframe");
      if (f) f.remove();
      window.removeEventListener("message", listener);
    }
  };
  window.addEventListener("message", listener);
}

// This function gets injected directly into the page for Moodboard
function injectMoodboardUI() {
  // CRITICAL MEMORY FIX: Destroy the Segmentation AI iframe completely
  const scissor = document.getElementById("web-scissor-iframe");
  if (scissor) scissor.remove();

  const existing = document.getElementById("web-moodboard-iframe");
  if (existing) return;

  const iframe = document.createElement("iframe");
  iframe.id = "web-moodboard-iframe";
  
  Object.assign(iframe.style, {
    position: "fixed",
    top: "0",
    left: "0",
    width: "100vw",
    height: "100vh",
    border: "none",
    zIndex: "2147483647",
    background: "transparent",
    display: "block"
  });
  
  iframe.src = chrome.runtime.getURL("moodboard.html");
  document.body.appendChild(iframe);
  
  const listener = (e) => {
    if (e.data && e.data.action === "close-web-scissor") {
      const f = document.getElementById("web-moodboard-iframe");
      if (f) f.remove();
      window.removeEventListener("message", listener);
    }
  };
  window.addEventListener("message", listener);
}

// Listen for messages from iframe or sidepanel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'open_side_panel' && sender.tab) {
    chrome.sidePanel.open({ windowId: sender.tab.windowId });
  }
  
  if (message.action === 'open_moodboard') {
    // Find active tab and inject moodboard UI
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const activeTab = tabs[0];
        if (activeTab && activeTab.url && !activeTab.url.startsWith('chrome://') && !activeTab.url.startsWith('chrome-extension://')) {
            chrome.scripting.executeScript({
                target: { tabId: activeTab.id },
                func: injectMoodboardUI
            }).catch(err => console.warn("Injection error:", err));
        } else {
            console.warn("Cannot inject Web Scissor onto restricted Chrome pages.");
        }
    });
  }
});
