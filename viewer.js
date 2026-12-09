(function () {
  'use strict';

  const frame = document.getElementById('render-frame');
  const statusEl = document.getElementById('status');
  let currentBlobUrl = null;

  function showStatus(text, isError = false) {
    statusEl.textContent = text;
    statusEl.classList.remove('hidden');
    statusEl.classList.toggle('error', isError);
  }

  function hideStatus() {
    statusEl.classList.add('hidden');
  }

  function renderHtml(html, filename) {
    console.log('[GDrive HTML Preview][viewer] Rendering HTML', {
      filename,
      length: html.length,
    });
    if (filename) {
      document.title = filename;
    }
    if (currentBlobUrl) {
      URL.revokeObjectURL(currentBlobUrl);
      currentBlobUrl = null;
    }
    const blob = new Blob([html], { type: 'text/html; charset=utf-8' });
    currentBlobUrl = URL.createObjectURL(blob);
    frame.src = currentBlobUrl;
    hideStatus();
  }

  window.addEventListener('message', (event) => {
    if (
      event.origin !== 'https://drive.google.com' &&
      event.origin !== window.location.origin
    ) {
      return;
    }
    const data = event.data;
    if (!data || data.type !== 'RENDER_HTML') return;
    if (typeof data.html === 'string') {
      renderHtml(data.html, data.filename);
    }
  });

  // Standalone tab mode: viewer.html?fileId=...&name=...
  const params = new URLSearchParams(window.location.search);
  const fileId = params.get('fileId');
  const filename = params.get('name');

  if (fileId) {
    showStatus(`Loading ${filename || 'HTML preview'}…`);
    chrome.runtime.sendMessage(
      { type: 'FETCH_DRIVE_HTML', fileId },
      (response) => {
        if (chrome.runtime.lastError) {
          showStatus(chrome.runtime.lastError.message, true);
          return;
        }
        if (!response || !response.ok) {
          showStatus(
            (response && response.error) || 'Failed to load HTML file from Google Drive.',
            true
          );
          return;
        }
        renderHtml(response.html, filename);
      }
    );
  } else if (window.parent !== window) {
    // Notify parent content script that viewer iframe is ready
    console.log('[GDrive HTML Preview][viewer] Posting VIEWER_READY');
    window.parent.postMessage({ type: 'VIEWER_READY' }, 'https://drive.google.com');
  }

  window.addEventListener('beforeunload', () => {
    if (currentBlobUrl) {
      URL.revokeObjectURL(currentBlobUrl);
      currentBlobUrl = null;
    }
  });
})();
