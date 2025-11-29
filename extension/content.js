let currentPartnerId = null;
let observer = null;

// 1. Detect URL Change (Context Switch)
function checkUrl() {
    const match = window.location.href.match(/channels\/@me\/(\d+)/);
    if (match) {
        const newPartnerId = match[1];
        if (newPartnerId !== currentPartnerId) {
            // Context Switch
            if (currentPartnerId) {
                chrome.runtime.sendMessage({ type: "CONTEXT_SWITCH", partnerId: currentPartnerId });
            }
            currentPartnerId = newPartnerId;
            console.log("Sentinel-State: Monitoring Chat with", currentPartnerId);
            startObserving();
        }
    }
}

// Check URL periodically (Discord is SPA)
setInterval(checkUrl, 1000);

// 2. Scrape Messages
function startObserving() {
    if (observer) observer.disconnect();

    const targetNode = document.querySelector('main[class^="chatContent"]'); // Selector might need tuning for Discord updates
    if (!targetNode) {
        // Retry if DOM not ready
        setTimeout(startObserving, 2000);
        return;
    }

    observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            mutation.addedNodes.forEach((node) => {
                if (node.nodeType === 1 && node.matches('li[class^="messageListItem"]')) {
                    processMessageNode(node);
                }
            });
        });
    });

    observer.observe(targetNode, { childList: true, subtree: true });
}

function processMessageNode(node) {
    // Extract text, sender, timestamp
    // Note: Selectors are fragile and need to be verified against current Discord DOM
    const content = node.innerText;
    // Simple heuristic: If it has "timestamp", it's a message.
    // Real implementation needs precise selectors for content vs metadata.

    // For MVP, let's grab the whole text content of the list item
    const text = content;
    const timestamp = new Date().toISOString(); // Use capture time for simplicity

    // Determine sender (User vs Partner)
    // Discord doesn't easily expose "me" vs "them" in classes without analysis, 
    // but we can check if the username matches the logged-in user (harder) 
    // or just send it all and let AI figure it out from context/names if captured.
    // For MVP: We send "unknown" or try to parse.

    const payload = {
        sender: "unknown", // AI will infer from context or we improve scraping
        text: text,
        timestamp: timestamp,
        partnerId: currentPartnerId
    };

    chrome.runtime.sendMessage({ type: "NEW_MESSAGE", payload: payload });
}

// 3. Handle Alerts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === "ALERT") {
        showOverlay(request.reason, request.risk);
    }
});

function showOverlay(reason, risk) {
    const overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.top = '0';
    overlay.style.left = '0';
    overlay.style.width = '100vw';
    overlay.style.height = '100vh';
    overlay.style.backgroundColor = 'rgba(255, 0, 0, 0.3)';
    overlay.style.zIndex = '99999';
    overlay.style.pointerEvents = 'none'; // Let user click through? Or block?
    overlay.style.display = 'flex';
    overlay.style.justifyContent = 'center';
    overlay.style.alignItems = 'center';

    const box = document.createElement('div');
    box.style.backgroundColor = 'white';
    box.style.padding = '20px';
    box.style.borderRadius = '10px';
    box.style.border = '2px solid red';
    box.style.pointerEvents = 'auto';
    box.innerHTML = `
        <h2 style="color: red;">⚠️ Safety Alert (Risk: ${risk}%)</h2>
        <p>${reason}</p>
        <button id="dismiss-btn">Dismiss</button>
    `;

    overlay.appendChild(box);
    document.body.appendChild(overlay);

    document.getElementById('dismiss-btn').addEventListener('click', () => {
        overlay.remove();
    });
}
