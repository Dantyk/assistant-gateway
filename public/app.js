(() => {
  const $ = (s)=>document.querySelector(s);
  const input = $('#input'), send = $('#send'), log = $('#log'), status = $('#status'), mic = $('#mic'), tts = $('#tts');

  async function apiAsk(q){
    const r = await fetch('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ q }) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }

  function addLog(title, body){
    const div = document.createElement('div');
    div.className = 'item';
    div.innerHTML = `<strong>${title}</strong><pre>${body}</pre>`;
    log.prepend(div);
  }

  async function onSend(){
    const q = (input.value || '').trim();
    if (!q) return;
    status.textContent = '🧠 Premýšľam...';
    send.disabled = true;
    try {
      const res = await apiAsk(q);
      addLog(q, JSON.stringify(res, null, 2));
      if (tts.checked && 'speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(res.text);
        u.lang = 'sk-SK';
        speechSynthesis.speak(u);
      }
      status.textContent = '✅ Hotovo';
    } catch(e){
      status.textContent = '❌ Chyba';
      addLog('Chyba', String(e));
    } finally {
      send.disabled = false;
    }
  }

  send.addEventListener('click', onSend);
  input.addEventListener('keydown', (e)=>{ if (e.key==='Enter') onSend(); });

  // jednoduchý mic (Web Speech API – nemusí byť dostupný vo všetkých prehliadačoch)
  mic.addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return alert('SpeechRecognition nie je podporované');
    const rec = new SR();
    rec.lang = 'sk-SK';
    rec.onresult = (e) => {
      const tx = e.results[0][0].transcript;
      input.value = tx;
      onSend();
    };
    rec.onerror = (e) => console.warn(e);
    rec.start();
  });
})();
