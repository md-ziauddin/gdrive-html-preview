# Google Drive HTML Preview

A lightweight Chrome/Chromium Manifest V3 extension that automatically renders `.html` and `.htm` files directly inside Google Drive (`drive.google.com`) instead of displaying raw HTML source code.

## Features

- **Automatic HTML Rendering**: Opening any `.html`, `.htm`, or `.xhtml` file in Google Drive renders the live page inside the Drive preview overlay—no need to download each file first.
- **Preserves Drive Controls**: Keeps Google Drive's top toolbar (Close, Download, Print, Share) and Next/Previous navigation arrows accessible.
- **Quick Controls**:
  - **View Source / Preview HTML** toggle to switch between the rendered page and raw source.
  - **Open in Tab** to view the rendered HTML in a full browser tab.
  - **Reload** to re-fetch the file.
- **Sandboxed Execution**: Renders HTML inside a sandboxed `<iframe>` (`allow-scripts allow-forms allow-popups allow-modals`, without `allow-same-origin`) so CSS, dark mode, and interactive scripts work while staying isolated from your Google Drive session.
- **No API Keys or OAuth Setup**: Uses your existing authenticated Google Drive browser session.

## Installation (Developer Mode)

1. Clone or download this repository.
2. Open Chrome/Edge/Brave and navigate to `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `gdrive-html-preview` folder.
5. Open any `.html` file in Google Drive.

## Testing

Run the unit tests with Node.js:

```bash
node --test tests/drive_helpers.test.js
```
