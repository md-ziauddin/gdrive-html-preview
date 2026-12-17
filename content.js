(function () {
  'use strict';

  const helpers = window.GDriveHtmlHelpers;
  if (!helpers) return;

  const VIEWER_ORIGIN = new URL(chrome.runtime.getURL('viewer.html')).origin;
  const ROOT_ID = 'gdrive-html-preview-root';
  const CONTROLS_ID = 'gdrive-html-preview-controls';
  const LOG_PREFIX = '[GDrive HTML Preview]';
  const isViewerIframe = window !== window.top && window.location.pathname.startsWith('/viewer/');

  function log(...args) {
    console.log(LOG_PREFIX, ...args);
  }

  function warn(...args) {
    console.warn(LOG_PREFIX, ...args);
  }

  log('Content script loaded on', window.location.href, { isViewerIframe });

  let autoPreviewEnabled = true;
  let activeKey = null;
  let dismissedKey = null;
  let activeFileId = null;
  let activeFilename = null;
  let activeHtml = null;
  let viewerReady = false;
  let isSourceMode = false;
  let scanTimer = null;

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findPreviewContainer() {
    // Inside Google Drive's /viewer/main iframe
    if (isViewerIframe) {
      return document.body;
    }

    // If the top frame has a visible /viewer/ iframe, let the iframe's content script handle it
    if (window === window.top) {
      const viewerIframe = document.querySelector('iframe[src*="/viewer/"]');
      if (viewerIframe && isElementVisible(viewerIframe)) {
        return null;
      }
    }

    // Check full-page /file/d/<ID>/view first
    if (/\/file\/d\/[a-zA-Z0-9_-]+/.test(window.location.pathname)) {
      return document.body;
    }

    // Check known modal/lightbox overlay selectors in folder view
    const candidates = document.querySelectorAll(
      '[role="dialog"], [aria-modal="true"], .a-b-K, .ndfHFb-c4YZDc'
    );
    for (const el of candidates) {
      if (!isElementVisible(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width >= window.innerWidth * 0.5 && rect.height >= window.innerHeight * 0.5) {
        return el;
      }
    }

    // Fallback 1: look for a large overlay containing a top-left Close/Back button
    const closeBtns = document.querySelectorAll(
      '[aria-label*="Close" i], [data-tooltip*="Close" i], [aria-label*="Back" i]'
    );
    for (const btn of closeBtns) {
      if (!isElementVisible(btn)) continue;
      const btnRect = btn.getBoundingClientRect();
      if (btnRect.top > 100 || btnRect.left > 140) continue;
      let parent = btn.parentElement;
      while (parent && parent !== document.documentElement) {
        const rect = parent.getBoundingClientRect();
        if (rect.width >= window.innerWidth * 0.7 && rect.height >= window.innerHeight * 0.7) {
          return parent;
        }
        parent = parent.parentElement;
      }
    }

    // Fallback 2: Drive previewer top bar has Download/Share/"Open with" alongside an .html filename
    const downloadOrShare = document.querySelector(
      '[aria-label*="Download" i], [data-tooltip*="Download" i]'
    );
    if (downloadOrShare && isElementVisible(downloadOrShare)) {
      const r = downloadOrShare.getBoundingClientRect();
      if (r.top < 120) {
        return document.body;
      }
    }

    return null;
  }

  function extractHtmlFilenameFromString(str) {
    if (typeof str !== 'string') return null;
    const cleaned = str
      .trim()
      .replace(/^(?:Rename|Preview|Open|Download|Share|More actions for)\s+/i, '');
    if (!cleaned) return null;
    if (helpers.isHtmlFilename(cleaned)) return cleaned;
    const match = cleaned.match(/([^\s/\\:*?"<>|\n]+\.(?:html?|xhtml))\b/i);
    return match ? match[1] : null;
  }

  function findHtmlFilename(previewRoot, maxTop = 150) {
    const roots = previewRoot && previewRoot !== document.body
      ? [previewRoot, document.body]
      : [document.body];

    for (const searchRoot of roots) {
      const elements = searchRoot.querySelectorAll(
        'div, span, h1, h2, a, button, [role="heading"], [data-tooltip], [aria-label], [title]'
      );

      for (const el of elements) {
        if (el.closest(`#${ROOT_ID}`) || el.closest(`#${CONTROLS_ID}`)) continue;
        if (!isElementVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        // Filename in Drive's viewer header sits in the top bar
        if (rect.top > maxTop || rect.height > 64) continue;

        // Prefer leaf text or shallow heading/label text
        if (el.childElementCount <= 2) {
          const text = (el.textContent || '').trim();
          if (text && text.length < 200) {
            if (helpers.isHtmlFilename(text)) return text;
            const extracted = extractHtmlFilenameFromString(text);
            if (extracted) return extracted;
          }
        }

        for (const attr of ['aria-label', 'data-tooltip', 'title']) {
          const val = (el.getAttribute(attr) || '').trim();
          const extracted = extractHtmlFilenameFromString(val);
          if (extracted) {
            return extracted;
          }
        }
      }
    }

    const title = document.title.replace(/\s*-\s*Google Drive$/i, '').trim();
    if (helpers.isHtmlFilename(title)) {
      return title;
    }

    return null;
  }

  function resolveFileId(previewRoot, filename) {
    const fromUrl = helpers.extractFileIdFromUrl(window.location.href);
    if (fromUrl) return fromUrl;

    if (previewRoot) {
      const iframes = previewRoot.querySelectorAll('iframe[src]');
      for (const iframe of iframes) {
        const id = helpers.extractFileIdFromUrl(iframe.src);
        if (id) return id;
      }

      const links = previewRoot.querySelectorAll('a[href*="/file/d/"], a[href*="id="]');
      for (const link of links) {
        const id = helpers.extractFileIdFromUrl(link.href);
        if (id) return id;
      }

      const dataIdEl = previewRoot.querySelector('[data-id]');
      if (dataIdEl) {
        const id = dataIdEl.getAttribute('data-id');
        if (helpers.isValidDriveFileId(id)) return id;
      }
    }

    // Selected item in Drive folder list/grid behind the modal
    const selected = document.querySelectorAll('[aria-selected="true"][data-id]');
    for (const el of selected) {
      const id = el.getAttribute('data-id');
      if (helpers.isValidDriveFileId(id)) {
        if (!filename || (el.textContent || '').includes(filename)) {
          return id;
        }
      }
    }

    // Any [data-id] row/card matching the filename
    if (filename) {
      const items = document.querySelectorAll('[data-id]');
      for (const el of items) {
        const id = el.getAttribute('data-id');
        if (helpers.isValidDriveFileId(id) && (el.textContent || '').includes(filename)) {
          return id;
        }
      }
    }

    return null;
  }

  function extractDomFallbackHtml(previewRoot) {
    if (!previewRoot) return null;
    const pre = previewRoot.querySelector('pre');
    if (pre && pre.textContent && pre.textContent.trim().length > 0) {
      return pre.textContent;
    }
    return null;
  }

  function computeOverlayBounds(previewRoot) {
    let top = 58;
    const headerCandidates = (previewRoot || document).querySelectorAll(
      '[role="toolbar"], [aria-label*="Close" i], [data-tooltip*="Close" i]'
    );
    for (const el of headerCandidates) {
      if (!isElementVisible(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top < 80 && rect.bottom > 36 && rect.bottom <= 80) {
        top = Math.max(top, Math.ceil(rect.bottom) + 2);
      }
    }

    // Keep Prev/Next side arrows clickable if present
    let sideMargin = 0;
    const navButtons = (previewRoot || document).querySelectorAll(
      '[aria-label*="Previous" i], [aria-label*="Next" i], [data-tooltip*="Previous" i], [data-tooltip*="Next" i]'
    );
    for (const btn of navButtons) {
      if (isElementVisible(btn)) {
        sideMargin = 56;
        break;
      }
    }

    return { top, sideMargin };
  }

  function teardownOverlay() {
    const root = document.getElementById(ROOT_ID);
    if (root) root.remove();
    const controls = document.getElementById(CONTROLS_ID);
    if (controls) controls.remove();
    activeKey = null;
    activeFileId = null;
    activeFilename = null;
    activeHtml = null;
    viewerReady = false;
    isSourceMode = false;
  }

  function findDriveCloseButton() {
    const closeBtns = document.querySelectorAll(
      '[aria-label*="Close" i], [data-tooltip*="Close" i], [aria-label*="Back" i]'
    );
    for (const btn of closeBtns) {
      if (btn.closest(`#${ROOT_ID}`) || btn.closest(`#${CONTROLS_ID}`)) continue;
      if (!isElementVisible(btn)) continue;
      const rect = btn.getBoundingClientRect();
      if (rect.top < 100 && rect.left < 140) {
        return btn;
      }
    }
    return null;
  }

  function closePreview() {
    log('Close action clicked for', activeFilename);
    dismissedKey = activeKey;
    teardownOverlay();
    const driveCloseBtn = findDriveCloseButton();
    if (driveCloseBtn) {
      driveCloseBtn.click();
    }
  }

  function sendHtmlToViewer() {
    const frame = document.getElementById('gdrive-html-preview-frame');
    if (!frame || !frame.contentWindow || !viewerReady || typeof activeHtml !== 'string') {
      log('sendHtmlToViewer deferred', {
        hasFrame: Boolean(frame),
        viewerReady,
        hasHtml: typeof activeHtml === 'string',
      });
      return;
    }
    log('Posting RENDER_HTML to viewer iframe', {
      filename: activeFilename,
      htmlLength: activeHtml.length,
    });
    frame.contentWindow.postMessage(
      {
        type: 'RENDER_HTML',
        html: activeHtml,
        filename: activeFilename,
      },
      VIEWER_ORIGIN
    );
  }

  function updateStatus(text, isError = false) {
    const status = document.getElementById('gdrive-html-preview-status');
    if (!status) return;
    if (!text) {
      status.classList.add('hidden');
      status.classList.remove('error');
      status.innerHTML = '';
      return;
    }
    status.classList.remove('hidden');
    status.classList.toggle('error', isError);
    status.innerHTML = isError
      ? `<div>${escapeHtml(text)}</div>`
      : `<div class="gdrive-html-spinner"></div><div>${escapeHtml(text)}</div>`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function updateToggleUi() {
    const root = document.getElementById(ROOT_ID);
    const toggleBtn = document.getElementById('gdrive-html-toggle-btn');
    if (root) {
      root.classList.toggle('source-mode', isSourceMode);
    }
    if (toggleBtn) {
      toggleBtn.textContent = isSourceMode ? 'Preview HTML' : 'View Source';
      toggleBtn.classList.toggle('primary', isSourceMode);
    }
  }

  function mountOverlay(previewRoot, fileId, filename) {
    teardownOverlay();

    activeFileId = fileId;
    activeFilename = filename;
    activeKey = `${fileId || 'dom'}::${filename}`;
    isSourceMode = !autoPreviewEnabled;

    const { top, sideMargin } = computeOverlayBounds(previewRoot);

    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.style.top = `${top}px`;
    root.style.left = `${sideMargin}px`;
    root.style.right = `${sideMargin}px`;
    root.style.bottom = '0px';

    const status = document.createElement('div');
    status.id = 'gdrive-html-preview-status';

    const frame = document.createElement('iframe');
    frame.id = 'gdrive-html-preview-frame';
    frame.src = chrome.runtime.getURL('viewer.html');

    root.appendChild(status);
    root.appendChild(frame);
    document.body.appendChild(root);

    const controls = document.createElement('div');
    controls.id = CONTROLS_ID;
    controls.style.top = `${top + 10}px`;
    controls.style.right = `${Math.max(sideMargin + 16, 16)}px`;

    const toggleBtn = document.createElement('button');
    toggleBtn.id = 'gdrive-html-toggle-btn';
    toggleBtn.className = 'gdrive-html-btn';
    toggleBtn.addEventListener('click', () => {
      isSourceMode = !isSourceMode;
      updateToggleUi();
      if (!isSourceMode && !activeHtml && activeFileId) {
        loadHtmlContent(activeFileId, false);
      }
    });

    const reloadBtn = document.createElement('button');
    reloadBtn.className = 'gdrive-html-btn';
    reloadBtn.textContent = 'Reload';
    reloadBtn.title = 'Reload HTML preview';
    reloadBtn.addEventListener('click', () => {
      if (activeFileId) {
        isSourceMode = false;
        updateToggleUi();
        loadHtmlContent(activeFileId, true);
      }
    });

    const newTabBtn = document.createElement('button');
    newTabBtn.className = 'gdrive-html-btn';
    newTabBtn.textContent = 'Open in Tab';
    newTabBtn.title = 'Open rendered HTML in a new tab';
    newTabBtn.addEventListener('click', () => {
      if (activeFileId) {
        chrome.runtime.sendMessage({
          type: 'OPEN_IN_TAB',
          fileId: activeFileId,
          filename: activeFilename,
        });
      }
    });

    const closeBtn = document.createElement('button');
    closeBtn.id = 'gdrive-html-close-btn';
    closeBtn.className = 'gdrive-html-btn close';
    closeBtn.textContent = '✕ Close';
    closeBtn.title = 'Close HTML preview';
    closeBtn.addEventListener('click', closePreview);

    controls.appendChild(toggleBtn);
    if (fileId) {
      controls.appendChild(reloadBtn);
      controls.appendChild(newTabBtn);
    }
    controls.appendChild(closeBtn);
    document.body.appendChild(controls);

    updateToggleUi();

    if (fileId) {
      loadHtmlContent(fileId, false);
    } else {
      const fallback = extractDomFallbackHtml(previewRoot);
      if (fallback) {
        activeHtml = fallback;
        updateStatus('');
        sendHtmlToViewer();
      } else {
        updateStatus('Could not determine Google Drive file ID for this HTML file.', true);
      }
    }
  }

  function loadHtmlContent(fileId, forceReload) {
    log('Requesting FETCH_DRIVE_HTML', { fileId, forceReload, filename: activeFilename });
    updateStatus(`Rendering ${activeFilename || 'HTML file'}…`);
    chrome.runtime.sendMessage(
      { type: 'FETCH_DRIVE_HTML', fileId, forceReload },
      (response) => {
        if (activeFileId !== fileId) return;
        if (chrome.runtime.lastError) {
          warn('FETCH_DRIVE_HTML runtime error:', chrome.runtime.lastError.message);
          updateStatus(chrome.runtime.lastError.message, true);
          return;
        }
        if (!response || !response.ok) {
          warn('FETCH_DRIVE_HTML failed:', response);
          updateStatus(
            (response && response.error) || 'Failed to fetch HTML file from Google Drive.',
            true
          );
          return;
        }
        log('FETCH_DRIVE_HTML succeeded', {
          fileId,
          htmlLength: response.html ? response.html.length : 0,
        });
        activeHtml = response.html;
        updateStatus('');
        sendHtmlToViewer();
      }
    );
  }

  function requestFileIdFromTopFrame(filename) {
    if (window === window.top) return Promise.resolve(null);
    return new Promise((resolve) => {
      const requestId = Math.random().toString(36).slice(2);
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve(null);
      }, 600);

      function onMsg(event) {
        if (event.origin !== 'https://drive.google.com') return;
        const d = event.data;
        if (d && d.type === 'GDRIVE_HTML_RESPONSE_FILE_ID' && d.requestId === requestId) {
          clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          resolve(d.fileId || null);
        }
      }

      window.addEventListener('message', onMsg);
      window.top.postMessage(
        { type: 'GDRIVE_HTML_REQUEST_FILE_ID', requestId, filename },
        'https://drive.google.com'
      );
    });
  }

  async function checkAndMount() {
    let previewRoot = findPreviewContainer();
    if (!previewRoot) {
      // If a preview is already active and the .html filename is still in the top 85px bar,
      // keep the overlay mounted instead of tearing down during Drive DOM transitions.
      if (activeKey && activeFilename && findHtmlFilename(document.body, 85) === activeFilename) {
        return;
      }
      dismissedKey = null;
      if (activeKey) {
        const topButtons = Array.from(
          document.querySelectorAll('button, [role="button"]')
        )
          .filter((b) => isElementVisible(b) && b.getBoundingClientRect().top < 120)
          .map((b) => b.getAttribute('aria-label') || b.getAttribute('data-tooltip') || b.textContent.trim())
          .filter(Boolean)
          .slice(0, 12);
        log('Preview closed, tearing down overlay', { topButtons });
        teardownOverlay();
      }
      return;
    }

    const filename = findHtmlFilename(previewRoot);
    if (!filename) {
      dismissedKey = null;
      if (!isViewerIframe) {
        const iframeSrcs = Array.from(document.querySelectorAll('iframe'))
          .map((f) => f.src)
          .filter(Boolean);
        const topHtmlHints = Array.from(document.querySelectorAll('div, span, h1, h2, [role="heading"]'))
          .filter((el) => isElementVisible(el) && el.getBoundingClientRect().top < 150 && el.childElementCount <= 2)
          .map((el) => (el.textContent || '').trim())
          .filter((t) => t && t.length < 120 && /\.htm/i.test(t))
          .slice(0, 5);
        log(
          'Preview container found, but no .html/.htm filename detected in header',
          JSON.stringify({
            tag: previewRoot.tagName,
            role: previewRoot.getAttribute && previewRoot.getAttribute('role'),
            className: previewRoot.className,
            url: window.location.href,
            title: document.title,
            iframeCount: iframeSrcs.length,
            iframeSrcs: iframeSrcs.slice(0, 5),
            topHtmlHints,
          })
        );
      }
      if (activeKey) teardownOverlay();
      return;
    }

    let fileId = resolveFileId(previewRoot, filename);
    if (!fileId && isViewerIframe) {
      fileId = await requestFileIdFromTopFrame(filename);
    }
    const nextKey = `${fileId || 'dom'}::${filename}`;

    if (nextKey === activeKey || nextKey === dismissedKey) {
      return;
    }
    dismissedKey = null;

    log('Detected HTML preview', {
      filename,
      fileId,
      isViewerIframe,
      url: window.location.href,
      autoPreviewEnabled,
      containerTag: previewRoot.tagName,
      containerClass: previewRoot.className,
    });
    mountOverlay(previewRoot, fileId, filename);
  }

  function scheduleScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(checkAndMount, 150);
  }

  window.addEventListener('message', (event) => {
    if (event.origin === VIEWER_ORIGIN && event.data && event.data.type === 'VIEWER_READY') {
      log('Received VIEWER_READY from viewer iframe');
      viewerReady = true;
      sendHtmlToViewer();
      return;
    }
    if (
      window === window.top &&
      event.origin === 'https://drive.google.com' &&
      event.data &&
      event.data.type === 'GDRIVE_HTML_REQUEST_FILE_ID'
    ) {
      const fileId = resolveFileId(document.body, event.data.filename);
      if (event.source) {
        event.source.postMessage(
          {
            type: 'GDRIVE_HTML_RESPONSE_FILE_ID',
            requestId: event.data.requestId,
            fileId,
          },
          'https://drive.google.com'
        );
      }
    }
  });

  chrome.storage.local.get(['autoPreview'], (res) => {
    autoPreviewEnabled = res.autoPreview !== false;
    scheduleScan();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.autoPreview) {
      autoPreviewEnabled = changes.autoPreview.newValue !== false;
      if (activeKey) {
        isSourceMode = !autoPreviewEnabled;
        updateToggleUi();
      }
    }
  });

  // Watch Google Drive SPA DOM & URL updates
  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  const origPushState = history.pushState;
  history.pushState = function () {
    origPushState.apply(this, arguments);
    scheduleScan();
  };

  const origReplaceState = history.replaceState;
  history.replaceState = function () {
    origReplaceState.apply(this, arguments);
    scheduleScan();
  };

  window.addEventListener('popstate', scheduleScan);
  window.addEventListener('hashchange', scheduleScan);
  document.addEventListener('dblclick', () => {
    setTimeout(checkAndMount, 250);
    setTimeout(checkAndMount, 800);
  });
})();
