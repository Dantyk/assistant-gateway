const $ = s => document.querySelector(s);
const LS_THREAD = 'assistant_thread_id';
let sending = false;

function setBusy(b) {
  sending = b;
  $('#send').disabled = b;
  $('#mic').disabled = b;
  $('#input').disabled = b;
  $('#status').textContent = b ? 'Odosielam...' : 'Pripravené.';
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

async function callAssistant(text) {
  const thread_id = localStorage.getItem(LS_THREAD) || null;
  setBusy(true);
  try {
    const resp = await fetch('/assistant/api/command', {
      method: 'POST',
      headers: { 'Content-Type':'application/json' },
      body: JSON.stringify({ input: text, thread_id })
    });
    const data = await resp.json();

    if (!resp.ok) {
      log(`<b>Chyba:</b> ${data.error || ('HTTP ' + resp.status)}`);
      speak('Nastala chyba.');
      return;
    }

    if (data.thread_id) localStorage.setItem(LS_THREAD, data.thread_id);

    if (data.status === 'completed') {
      const reply = data.reply || 'Hotovo.';
      const html = marked.parse(reply);
      log(`<b>Asistent:</b> ${html}`);
      speak(reply);
      return;
    }
    if (['timeout','failed','cancelled','expired'].includes(data.status)) {
      log(`<b>Zlyhalo:</b> ${data.error || data.status}`);
      speak('Príkaz zlyhal.');
      return;
    }

    log(`<b>Odpoveď:</b> <pre>${JSON.stringify(data, null, 2)}</pre>`);
  } finally {
    setBusy(false);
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
