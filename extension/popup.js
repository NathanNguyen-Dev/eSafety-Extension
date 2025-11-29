// Simple Supabase Auth Login via REST API (to avoid bundling the whole JS client in popup for MVP)
// In a production app, we'd bundle supabase-js.

const SUPABASE_URL = "YOUR_SUPABASE_URL"; // User needs to replace this or we fetch from background if possible
const SUPABASE_KEY = "YOUR_SUPABASE_ANON_KEY"; 

// Note: For this MVP, we might need the user to input these or hardcode them for the hackathon.
// Ideally, we'd have a settings page. For now, let's assume they are hardcoded or passed.
// To make it easier, let's ask the user to input them in the popup if not set? 
// Or better, just use the Login to get the JWT and assume the Extension is pre-configured.

document.getElementById('login-btn').addEventListener('click', async () => {
  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  const statusDiv = document.getElementById('status');
  const errorDiv = document.getElementById('error');

  // We need the Supabase URL/Key. 
  // For the hackathon, let's assume the user edits this file or we provide a way to input it.
  // For now, I'll put placeholders and a comment.
  
  if (SUPABASE_URL === "YOUR_SUPABASE_URL") {
      errorDiv.textContent = "Please configure SUPABASE_URL in popup.js";
      errorDiv.style.display = 'block';
      return;
  }

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_KEY
      },
      body: JSON.stringify({ email, password })
    });

    const data = await response.json();

    if (response.ok) {
      // Save token to storage
      chrome.storage.local.set({ 
        'supabase_token': data.access_token,
        'user_id': data.user.id
      }, () => {
        statusDiv.style.display = 'block';
        errorDiv.style.display = 'none';
        document.getElementById('login-form').style.display = 'none';
      });
    } else {
      throw new Error(data.error_description || data.msg || "Login failed");
    }
  } catch (err) {
    errorDiv.textContent = err.message;
    errorDiv.style.display = 'block';
  }
});

// Check if already logged in
chrome.storage.local.get(['supabase_token'], (result) => {
    if (result.supabase_token) {
        document.getElementById('status').style.display = 'block';
        document.getElementById('login-form').style.display = 'none';
    }
});
