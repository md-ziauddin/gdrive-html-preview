const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isHtmlFilename,
  extractFileIdFromUrl,
  extractConfirmDownloadUrl,
} = require('../drive_helpers.js');

test('isHtmlFilename matches .html, .htm, .xhtml case-insensitively', () => {
  assert.equal(isHtmlFilename('zenoti-parity-inventory0.html'), true);
  assert.equal(isHtmlFilename('REPORT.HTML'), true);
  assert.equal(isHtmlFilename('index.htm'), true);
  assert.equal(isHtmlFilename('page.xhtml'), true);
  assert.equal(isHtmlFilename('  report.html  '), true);

  assert.equal(isHtmlFilename('notes.txt'), false);
  assert.equal(isHtmlFilename('html-notes.pdf'), false);
  assert.equal(isHtmlFilename('line1\nreport.html'), false);
  assert.equal(isHtmlFilename(''), false);
  assert.equal(isHtmlFilename(null), false);
});

test('extractFileIdFromUrl extracts IDs from /file/d/ and query params', () => {
  assert.equal(
    extractFileIdFromUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    extractFileIdFromUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    extractFileIdFromUrl('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    extractFileIdFromUrl('https://drive.google.com/drive/folders/1FolderIdNotFileId'),
    null
  );
  assert.equal(
    extractFileIdFromUrl('https://studio.workspace.google.com/u/0/sidepanel/workflows?id=I0_1797496554858'),
    null
  );
  assert.equal(
    extractFileIdFromUrl('https://drive.google.com/viewer/main?id=I0_1797496554858'),
    null
  );
  assert.equal(extractFileIdFromUrl(''), null);
});

test('extractConfirmDownloadUrl parses virus-scan confirmation form', () => {
  const sampleHtml = `
    <html><body>
      <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
        <input type="hidden" name="id" value="1AbCdEfGhIjKlMnOpQrStUvWxYz">
        <input type="hidden" name="export" value="download">
        <input type="hidden" name="confirm" value="t">
        <input type="hidden" name="uuid" value="abc-123">
      </form>
    </body></html>
  `;
  const url = extractConfirmDownloadUrl(sampleHtml, '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(
    url,
    'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQrStUvWxYz&export=download&confirm=t&uuid=abc-123'
  );
});

test('extractConfirmDownloadUrl returns null for normal HTML files', () => {
  const normalHtml = '<!doctype html><html><body><h1>Hello</h1></body></html>';
  assert.equal(extractConfirmDownloadUrl(normalHtml, '1AbCdEfGhIjKlMnOp'), null);
});
