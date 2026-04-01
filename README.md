# Audio Stream Capturer Extension

A professional Chrome Extension designed to capture and join audio base64 chunks from network responses.

## Features
- **Network Interception**: Automatically detects and captures audio chunks from `/anonymous` API endpoints.
- **Auto-Join Mode**: Joins chunks per request for immediate playback.
- **Session Mode**: Collects multiple responses into a single session for batch processing.
- **Audio Tags**: Quick reference for ElevenLabs v3 audio tags to guide AI voice delivery.
- **Professional UI**: Minimal, modern interface with real-time status monitoring.

## Project Structure
- `src/background/`: Service worker for network monitoring using `chrome.debugger`.
- `src/popup/`: UI components (HTML, JS, CSS) for the extension popup.
- `public/`: Static assets including `manifest.json` and icons.

## Development
This project uses Vite for building the extension.
- `npm run build`: Compiles the source code into the `dist/` directory.

## Installation
1. Run `npm run build`.
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable "Developer mode".
4. Click "Load unpacked" and select the `dist/` directory.
