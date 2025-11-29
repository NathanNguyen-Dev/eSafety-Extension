let messageBuffer = [];
let lastFlushTime = Date.now();
const FLUSH_INTERVAL = 5 * 60 * 1000; // 5 minutes
const BUFFER_CAPACITY = 15;
const BACKEND_URL = "http://localhost:8000/analyze_chunk";

// Listen for messages from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === "NEW_MESSAGE") {
        handleNewMessage(request.payload);
    } else if (request.type === "CONTEXT_SWITCH") {
        flushBuffer(request.partnerId); // Flush previous context
    }
});

function handleNewMessage(payload) {
    messageBuffer.push(payload);

    const timeSinceLastFlush = Date.now() - lastFlushTime;

    if (messageBuffer.length >= BUFFER_CAPACITY || timeSinceLastFlush >= FLUSH_INTERVAL) {
        flushBuffer(payload.partnerId); // Assuming payload has partnerId, or we store current partnerId
    }
}

async function flushBuffer(partnerId) {
    if (messageBuffer.length === 0) return;

    const messagesToSend = [...messageBuffer];
    messageBuffer = []; // Clear buffer immediately
    lastFlushTime = Date.now();

    // Get Token
    chrome.storage.local.get(['supabase_token'], async (result) => {
        const token = result.supabase_token;
        if (!token) {
            console.log("No auth token, skipping analysis.");
            return;
        }

        try {
            const response = await fetch(BACKEND_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    partner_id: partnerId,
                    messages: messagesToSend
                })
            });

            const data = await response.json();

            if (data.alert) {
                // Send alert back to content script
                chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
                    if (tabs[0]) {
                        chrome.tabs.sendMessage(tabs[0].id, {
                            type: "ALERT",
                            reason: data.reason,
                            risk: data.new_risk
                        });
                    }
                });
            }

        } catch (error) {
            console.error("Backend Error:", error);
            // Ideally retry or log
        }
    });
}
