const $ = s => document.querySelector(s);
const LS_THREAD = 'assistant_thread_id';
let sending = false;
let currentAuth = null; // Stores whoami result

// Auto-detect authentication on page load
window.addEventListener('DOMContentLoaded', async () => {
  await checkAuth();
  updateAuthUI();
});

// Check authentication via /api/whoami
async function checkAuth() {
  try {
    const resp = await fetch('/assistant/api/whoami');
    if (resp.ok) {
      currentAuth = await resp.json();
      console.log('[AUTH] Current auth:', currentAuth);
      return currentAuth;
    }
  } catch (err) {
    console.error('[AUTH] Failed to check whoami:', err);
  }
  currentAuth = null;
  return null;
}

// Update UI based on auth state
function updateAuthUI() {
  const authInfo = $('#authInfo');
  const loginDialog = $('#loginDialog');
  const switchUserBtn = $('#switchUser');
  const logoutBtn = $('#logout');
  
  if (!currentAuth || currentAuth.requiresLogin) {
    // Show login dialog
    if (loginDialog) loginDialog.style.display = 'flex';
    if (authInfo) authInfo.innerHTML = '⚠️ <b>Vyžaduje sa prihlásenie</b>';
    if (switchUserBtn) switchUserBtn.style.display = 'none';
    if (logoutBtn) logoutBtn.style.display = 'none';
    return;
  }
  
  // Hide login dialog
  if (loginDialog) loginDialog.style.display = 'none';
  
  // Display current user and auth method
  const { user, role, authMethod, ip } = currentAuth;
  let methodIcon = '🔐';
  let methodText = '';
  
  if (authMethod === 'cookie') {
    methodIcon = '🍪';
    methodText = 'cookie';
  } else if (authMethod === 'ip-sso') {
    methodIcon = '🌐';
    methodText = `IP: ${ip}`;
  }
  
  if (authInfo) {
    authInfo.innerHTML = `${methodIcon} <b>${user}</b> <span style="opacity: 0.7;">(${role})</span> <span style="opacity: 0.5; font-size: 12px;">${methodText}</span>`;
  }
  
  // Show/hide switch user and logout buttons
  if (switchUserBtn) {
    switchUserBtn.style.display = authMethod === 'cookie' ? 'inline-flex' : 'none';
  }
  if (logoutBtn) {
    logoutBtn.style.display = authMethod === 'cookie' ? 'inline-flex' : 'none';
  }
}

// Login handler
document.addEventListener('DOMContentLoaded', () => {
  const loginBtn = $('#loginBtn');
  const userSelect = $('#userSelect');
  
  if (loginBtn && userSelect) {
    loginBtn.addEventListener('click', async () => {
      const userId = userSelect.value;
      if (!userId) {
        alert('Prosím vyber užívateľa.');
        return;
      }
      
      // Set cookie
      document.cookie = `user_id=${userId}; path=/; max-age=31536000`;
      
      // Re-check auth
      await checkAuth();
      updateAuthUI();
      
      log(`<b>✓ Prihlásený ako:</b> ${userId}`);
    });
  }
});

// Logout handler
document.addEventListener('DOMContentLoaded', () => {
  const logoutBtn = $('#logout');
  
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      // Clear cookie
      document.cookie = 'user_id=; path=/; max-age=0';
      
      // Re-check auth
      await checkAuth();
      updateAuthUI();
      
      log('<b>✓ Odhlásený</b>');
    });
  }
});

// Switch user handler
document.addEventListener('DOMContentLoaded', () => {
  const switchUserBtn = $('#switchUser');
  
  if (switchUserBtn) {
    switchUserBtn.addEventListener('click', () => {
      const loginDialog = $('#loginDialog');
      if (loginDialog) loginDialog.style.display = 'flex';
    });
  }
});


function setBusy(b) {
  sending = b;
  $('#send').disabled = b;
  $('#mic').disabled = b;
  $('#input').disabled = b;
  const statusText = b ? 'Odosielam...' : (currentAuth ? `Pripravené (${currentAuth.user})` : 'Pripravené');
  $('#status').textContent = statusText;
}

function log(html) {
  const div = document.createElement('div');
  div.className = 'item';
  div.innerHTML = html;
  $('#log').prepend(div);
}

function speak(text) {
  if (!$('#tts').checked) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'sk-SK';
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {}
}

async function callAssistant(text, isRetry = false) {
  const thread_id = localStorage.getItem(LS_THREAD) || null;
  setBusy(true);
  try {
    const resp = await fetch('/assistant/api/command', {
      method: 'POST',
      headers: { 'Content-Type':'application/json' },
      body: JSON.stringify({ input: text, thread_id })
    });
    
    // Check if response is JSON
    const contentType = resp.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      throw new Error(`Server vrátil neplatný formát: ${contentType || 'neznámy'} (HTTP ${resp.status})`);
    }
    
    const data = await resp.json();

    if (!resp.ok) {
      // Handle confirmation required (HTTP 409)
      if (resp.status === 409 && data.requestId) {
        await showConfirmationDialog(data, text);
        return;
      }
      
      const errorMsg = data.error || `HTTP ${resp.status}: ${resp.statusText}`;
      showErrorDialog(errorMsg, text);
      speak('Nastala chyba.');
      return;
    }

    if (data.thread_id) localStorage.setItem(LS_THREAD, data.thread_id);

    if (data.status === 'completed') {
      const reply = data.reply || 'Hotovo.';
      const ttsText = data.tts || reply;  // Use TTS-optimized text if available
      const html = marked.parse(reply);
      log(`<b>Asistent:</b> ${html}`);
      speak(ttsText);  // Speak the TTS-optimized version
      return;
    }
    if (['timeout','failed','cancelled','expired'].includes(data.status)) {
      const errorMsg = data.error || data.status;
      showErrorDialog(errorMsg, text);
      speak('Príkaz zlyhal.');
      return;
    }

    log(`<b>Odpoveď:</b> <pre>${JSON.stringify(data, null, 2)}</pre>`);
  } catch (err) {
    // Network error, CORS error, or JSON parse error
    const errorMsg = err.message || 'Nepodarilo sa pripojiť na server';
    showErrorDialog(errorMsg, text, isRetry);
    speak('Nastala chyba pripojenia.');
  } finally {
    setBusy(false);
  }
}

// Show confirmation dialog for risky operations (HTTP 409)
async function showConfirmationDialog(data, originalText) {
  const { requestId, capability, tool, message } = data;
  
  log(`<b style="color: #ff9800;">⚠️ Vyžaduje potvrdenie:</b> ${capability || tool?.op || 'operácia'}`);
  
  const confirmMsg = message || 
    `Túto operáciu je potrebné potvrdiť:\n\n` +
    `Operácia: ${capability || tool?.op || 'neznáma'}\n` +
    `Pôvodný príkaz: "${originalText}"\n\n` +
    `Chcete pokračovať?`;
  
  const shouldConfirm = confirm(confirmMsg);
  
  if (shouldConfirm) {
    setBusy(true);
    try {
      // Send confirmation
      const resp = await fetch('/assistant/api/assistant/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId })
      });
      
      const result = await resp.json();
      
      if (resp.ok) {
        // Extract reply from nested result object
        let reply = 'Operácia bola potvrdená a vykonaná.';
        
        if (typeof result.result === 'string') {
          reply = result.result;
        } else if (result.result?.output) {
          reply = result.result.output;
        } else if (result.result?.message) {
          reply = result.result.message;
        } else if (result.reply) {
          reply = result.reply;
        }
        
        const html = marked.parse(reply);
        log(`<b>Asistent:</b> ${html}`);
        speak(reply);
      } else {
        const errorMsg = result.error || `Potvrdenie zlyhalo (HTTP ${resp.status})`;
        log(`<b style="color: #d32f2f;">⚠️ Chyba:</b> ${errorMsg}`);
        speak('Potvrdenie zlyhalo.');
      }
    } catch (err) {
      log(`<b style="color: #d32f2f;">⚠️ Chyba:</b> ${err.message}`);
      speak('Nastala chyba pri potvrdení.');
    } finally {
      setBusy(false);
    }
  } else {
    log(`<b style="color: #999;">✕ Operácia zrušená používateľom</b>`);
    speak('Operácia zrušená.');
  }
}

// Show error dialog with retry option
function showErrorDialog(errorMsg, originalText, isRetry = false) {
  log(`<b style="color: #d32f2f;">⚠️ Chyba:</b> ${errorMsg}`);
  
  const shouldRetry = confirm(
    `Nastala chyba pri komunikácii so serverom:\n\n${errorMsg}\n\nChcete zopakovať odoslanie?`
  );
  
  if (shouldRetry && !isRetry) {
    // Retry the request
    setTimeout(() => callAssistant(originalText, true), 500);
  }
}

// UI handlers
$('#send').addEventListener('click', async () => {
  if (sending) return;                 // <- ochrana
  const t = $('#input').value.trim();
  if (!t) return;
  log(`<b>Ty:</b> ${t}`);
  $('#input').value = '';
  await callAssistant(t);
});

$('#input').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();                // <- zamedzí default správanie
    if (sending) return;
    $('#send').click();                // spusti click handler (už chránený)
  }
});

// Hlasový vstup (Web Speech API)
let rec;
$('#mic').addEventListener('click', () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { alert('Prehliadač nepodporuje hlasové rozpoznávanie.'); return; }
  if (!rec) {
    rec = new SR();
    rec.lang = 'sk-SK';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = async e => {
      const text = e.results[0][0].transcript;
      $('#input').value = text;
      log(`<b>Ty (hlas):</b> ${text}`);
      await callAssistant(text);
    };
    rec.onerror = e => console.warn(e.error);
    rec.onend = () => { $('#mic').disabled = false; $('#status').textContent = 'Pripravené.'; };
  }
  $('#mic').disabled = true;
  $('#status').textContent = 'Počúvam...';
  rec.start();
});
