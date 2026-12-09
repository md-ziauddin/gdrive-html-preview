(function () {
  'use strict';

  const toggle = document.getElementById('auto-preview-toggle');

  chrome.storage.local.get(['autoPreview'], (res) => {
    toggle.checked = res.autoPreview !== false;
  });

  toggle.addEventListener('change', () => {
    chrome.storage.local.set({ autoPreview: toggle.checked });
  });
})();
