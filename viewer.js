(function () {
  'use strict';

  const frame = document.getElementById('render-frame');
  const statusEl = document.getElementById('status');
  let sandboxReady = false;
  let pendingHtml = null;
  let pendingFilename = null;

  function showStatus(text, isError = false) {
    statusEl.textContent = text;
    statusEl.classList.remove('hidden');
    statusEl.classList.toggle('error', isError);
  }

  function hideStatus() {
    statusEl.classList.add('hidden');
  }

  function flushToSandbox() {
    if (!sandboxReady || typeof pendingHtml !== 'string' || !frame.contentWindow) {
      return;
    }
    console.log('[GDrive HTML Preview][viewer] Sending HTML to sandbox', {
      filename: pendingFilename,
      length: pendingHtml.length,
    });
    if (pendingFilename) {
      document.title = pendingFilename;
    }
    frame.contentWindow.postMessage(
      { type: 'RENDER_HTML', html: pendingHtml, filename: pendingFilename },
      '*'
    );
    hideStatus();
  }

  function renderHtml(html, filename) {
    pendingHtml = html;
    pendingFilename = filename;
    flushToSandbox();
  }

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data) return;

    if (data.type === 'SANDBOX_READY') {
      sandboxReady = true;
      flushToSandbox();
      return;
    }

    if (
      event.origin !== 'https://drive.google.com' &&
      event.origin !== window.location.origin
    ) {
      return;
    }
    if (data.type === 'RENDER_HTML' && typeof data.html === 'string') {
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
})();
