# Orbit — Robot Voice Assistant

A React + Express AI voice assistant. Doraemon/character branding has been removed; the app uses an original robot identity.

## Requirements
- Node.js 18.18+ (Node 20 LTS recommended)
- A Groq API key
- Updated Google Chrome for browser speech recognition

## Setup (Windows / VS Code)

1. Extract the ZIP and open the `robot-voice-assistant` folder in VS Code.
2. Open the terminal and run:

   ```bash
   npm install
   ```

3. Copy `.env.example` to a new file named `.env`.
4. Open `.env` and paste your Groq API key:

   ```env
   GROQ_API_KEY=your_real_key_here
   GROQ_MODEL=openai/gpt-oss-20b
   PORT=3000
   ```

5. Start the app:

   ```bash
   npm run dev
   ```

6. Open `http://localhost:5173`.

## Production build

```bash
npm run build
npm start
```

Open `http://localhost:3000`.

## Features
- React single-page interface with original animated robot UI
- Groq API called through Express backend (API key never shipped to browser)
- Roman Urdu/Hindi and English chat modes
- Browser speech recognition and speech synthesis
- Voice test, mute, stop, clear chat, loading state and request timeout
- PWA manifest and service worker
- App-shell caching for faster repeat visits and basic offline shell support
- API responses are deliberately not cached, to avoid stale/private conversation data

## Important notes
- Do not commit `.env` or share your API key. `.env` is ignored by Git.
- Voice input uses the browser's speech recognition service and generally needs internet.
- Voice quality depends on voices installed in the user's operating system/browser. Select a natural Hindi/English voice in Windows speech settings for best results.
- The PWA should be served over HTTPS when deployed. `localhost` is also treated as a secure context by browsers.
- The app cannot make the phone flashlight project an image; it is a voice assistant.
