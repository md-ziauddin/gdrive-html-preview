(function () {
  'use strict';

  const frame = document.getElementById('inner-frame');

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.type !== 'RENDER_HTML') return;
    if (typeof data.html === 'string') {
      frame.srcdoc = data.html;
    }
  });

  if (window.parent !== window) {
    window.parent.postMessage({ type: 'SANDBOX_READY' }, '*');
  }
})();
