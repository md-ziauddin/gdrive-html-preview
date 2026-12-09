(function (root) {
  'use strict';

  /**
   * Returns true if the given filename has an .html or .htm extension.
   * @param {string} name
   * @returns {boolean}
   */
  function isHtmlFilename(name) {
    if (typeof name !== 'string') return false;
    const trimmed = name.trim();
    if (!trimmed || trimmed.includes('\n')) return false;
    return /\.(html?|xhtml)$/i.test(trimmed);
  }

  /**
   * Extracts a Google Drive file ID from a URL string.
   * Supports /file/d/<ID>/..., ?id=<ID>, and #...id=<ID>.
   * @param {string} urlStr
   * @returns {string|null}
   */
  function extractFileIdFromUrl(urlStr) {
    if (typeof urlStr !== 'string' || !urlStr) return null;

    const pathMatch = urlStr.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (pathMatch) return pathMatch[1];

    const openMatch = urlStr.match(/[?&#]id=([a-zA-Z0-9_-]{10,})/);
    if (openMatch) return openMatch[1];

    return null;
  }

  /**
   * If Google Drive returned a virus-scan / large-file confirmation HTML page,
   * extracts the direct download URL with confirm/uuid parameters.
   * @param {string} htmlText
   * @param {string} fallbackFileId
   * @returns {string|null}
   */
  function extractConfirmDownloadUrl(htmlText, fallbackFileId) {
    if (typeof htmlText !== 'string' || !htmlText) return null;

    // Look for Drive's download-form action (drive.usercontent.google.com/download)
    const formMatch = htmlText.match(
      /<form[^>]*id=["']download-form["'][^>]*action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i
    );
    if (formMatch) {
      const action = formMatch[1].replace(/&amp;/g, '&');
      const formBody = formMatch[2];
      const params = new URLSearchParams();
      const inputRegex = /<input[^>]*type=["']hidden["'][^>]*>/gi;
      let match;
      while ((match = inputRegex.exec(formBody)) !== null) {
        const tag = match[0];
        const nameMatch = tag.match(/name=["']([^"']+)["']/i);
        const valMatch = tag.match(/value=["']([^"']*)["']/i);
        if (nameMatch) {
          params.set(nameMatch[1], valMatch ? valMatch[1] : '');
        }
      }
      if (!params.has('id') && fallbackFileId) {
        params.set('id', fallbackFileId);
      }
      const sep = action.includes('?') ? '&' : '?';
      return `${action}${sep}${params.toString()}`;
    }

    // Legacy uc?export=download&confirm=XXXX link
    const confirmLinkMatch = htmlText.match(
      /href=["'](\/uc\?export=download[^"']*confirm=[^"']+)["']/i
    );
    if (confirmLinkMatch) {
      return `https://drive.google.com${confirmLinkMatch[1].replace(/&amp;/g, '&')}`;
    }

    return null;
  }

  const api = {
    isHtmlFilename,
    extractFileIdFromUrl,
    extractConfirmDownloadUrl,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.GDriveHtmlHelpers = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
