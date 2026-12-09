importScripts('drive_helpers.js');

const MAX_CACHE_ENTRIES = 20;
const htmlCache = new Map();

function cacheSet(fileId, entry) {
  if (htmlCache.has(fileId)) {
    htmlCache.delete(fileId);
  } else if (htmlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = htmlCache.keys().next().value;
    htmlCache.delete(oldestKey);
  }
  htmlCache.set(fileId, entry);
}

async function fetchDriveHtml(fileId, forceReload = false) {
  if (!fileId) {
    throw new Error('Missing Google Drive file ID.');
  }

  if (!forceReload && htmlCache.has(fileId)) {
    console.log('[GDrive HTML Preview][bg] Cache hit for', fileId);
    return htmlCache.get(fileId);
  }

  const downloadUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
  console.log('[GDrive HTML Preview][bg] Fetching', downloadUrl);
  let response = await fetch(downloadUrl, {
    credentials: 'include',
    redirect: 'follow',
  });
  console.log('[GDrive HTML Preview][bg] Response', response.status, response.url);

  if (!response.ok) {
    throw new Error(`Google Drive returned HTTP ${response.status}`);
  }

  if (response.url && response.url.includes('accounts.google.com')) {
    throw new Error('Authentication required. Please sign in to Google Drive in this browser.');
  }

  let text = await response.text();
  console.log('[GDrive HTML Preview][bg] Fetched bytes/chars:', text.length);

  // Check if Drive returned a virus-scan confirmation page instead of the file itself
  const isVirusWarning =
    text.includes('id="download-form"') &&
    (text.includes('drive.usercontent.google.com/download') || text.includes('Virus scan warning'));

  if (isVirusWarning) {
    const confirmUrl = GDriveHtmlHelpers.extractConfirmDownloadUrl(text, fileId);
    if (confirmUrl) {
      response = await fetch(confirmUrl, {
        credentials: 'include',
        redirect: 'follow',
      });
      if (!response.ok) {
        throw new Error(`Confirmed download failed with HTTP ${response.status}`);
      }
      text = await response.text();
    }
  }

  const entry = { html: text, fetchedAt: Date.now() };
  cacheSet(fileId, entry);
  return entry;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['autoPreview'], (res) => {
    if (typeof res.autoPreview !== 'boolean') {
      chrome.storage.local.set({ autoPreview: true });
    }
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'FETCH_DRIVE_HTML') {
    fetchDriveHtml(message.fileId, Boolean(message.forceReload))
      .then((entry) => sendResponse({ ok: true, html: entry.html }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (message.type === 'OPEN_IN_TAB') {
    const url = new URL(chrome.runtime.getURL('viewer.html'));
    if (message.fileId) url.searchParams.set('fileId', message.fileId);
    if (message.filename) url.searchParams.set('name', message.filename);
    chrome.tabs.create({ url: url.toString() });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
