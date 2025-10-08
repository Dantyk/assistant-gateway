// register SW iba v secure contexe
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/assistant/sw.js');
} else {
  console.warn('SW vypnutý (nie je secure context)');
}
