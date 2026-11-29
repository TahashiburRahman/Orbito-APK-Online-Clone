# Changelog

## Firebase Mini Server (Pitch Mode) & Dual-Backend Online Switcher

### Added
- **Firebase Cloud Firestore + Google Auth Mini Server**:
  - Provisioned Firestore Enterprise (`firebase-applet-config.json`) and Auth for zero-VM multiplayer demos and pitching (10+ concurrent players on Spark free tier).
  - Created `firebase-blueprint.json`, `security_spec.md`, ESLint config (`eslint.config.mjs` with `@firebase/eslint-plugin-security-rules`), and hardened `firestore.rules` enforcing verified Google Auth, strict schema field allowlists, bounded 16-cell boards, active-turn ownership, monotonic `actionSeq`, terminal win locks, and `getAfter()` atomic matchmaking.
  - Implemented `src/firebase/firebaseClient.ts` (`getFirestore(app, firebaseConfig.firestoreDatabaseId)`, startup `testConnection()`, `signInWithPopup`, and structured `handleFirestoreError` / quota formatters) and `src/network/firebaseRoomService.ts` (transactional room create/join/lookup, `onSnapshot` sync, matchmaking queue, turn/Orbit validation, presence updates, and swapped-seat rematches).
- **Seamless Switcher Between Firebase Mini & Dedicated Server**:
  - Updated `src/network/useOnlineRoom.ts`, `src/utils/serverConfig.ts`, `src/components/TitleScreen.tsx`, `src/components/SettingsDrawer.tsx`, `src/components/GameHud.tsx`, and `src/App.tsx` so Web builds default to **Firebase Mini Server** while preserving **Dedicated Server (`server.ts`)** one tap away in **Settings → Online Server**.
  - Updated `README.md` with full Firebase setup, security-rules validation, pitch invite flow (`?room=CODE`), company server migration steps, and `Orbito-3D.apk` locations.

---

## Standalone Android APK, Production Multiplayer & WhatsApp Invite Links

### Added
- **Standalone Native Android Project (`android/`)**:
  - Generated and configured complete Capacitor Android project (`com.orbito3d.app`, app name `Orbito 3D`, minimum Android 9.0 / SDK 28).
  - Bundled `dist/` web & 3D assets cleanly inside the APK so `Pass Phone`, `VS Bot`, `Shop`, stats, and audio work 100% offline.
  - Added immersive fullscreen edge-to-edge `MainActivity.java`, `#1A120E` splash screen + Orbito 3D launcher icons across all Android densities, hardware back-button navigation, `@capacitor/haptics`, `@capacitor/status-bar`, `@capacitor/splash-screen`, `@capacitor/share`, and `@capacitor/app` lifecycle/deep linking.
  - Configured release signing via Gradle environment properties and renamed APK output to `Orbito-3D.apk`.
- **Canonical `/join/:code` Invite Links, WhatsApp Sharing & Mobile Fallback Page**:
  - Added SSR mobile landing page at `GET /join/:code` in `server.ts` with room status check, **Open Orbito 3D** Android Intent/deep-link button, **Download Orbito-3D.apk** link (`APK_DOWNLOAD_URL` / `GITHUB_REPO`), **Play in Browser** link, and 3-step install instructions.
  - Added **Share on WhatsApp** button (`wa.me` + formatted invite message), `@capacitor/share` native share sheet, and pasted-link code extraction in `TitleScreen.tsx`, plus an active-match confirmation modal when opening an invite while already playing.
- **Production Multiplayer Hardening (`server.ts`, `useOnlineRoom.ts`)**:
  - Added WebSocket `30s` server ping/pong heartbeat, client-side `20s` heartbeat + `appStateChange`/`online`/`visibilitychange` connection recovery, origin allowlist support (`ALLOWED_ORIGINS`), and atomic JSON room snapshot persistence across restarts (`DATA_DIR` / `SIGTERM`).
- **Cloud Run & Automated CI/CD (`Dockerfile`, `.github/workflows/build-android.yml`)**:
  - Added multi-stage `Dockerfile` and `.dockerignore` for single-instance WebSocket Cloud Run deployment.
  - Added `.github/workflows/build-android.yml` to build, sign, verify, and upload `Orbito-3D.apk` automatically.

---

## Localhost & GitHub-Ready Fixes

### Fixed
- **Resolved `npm install` `ERESOLVE` conflict**: Updated `esbuild` from `^0.25.0` to `^0.28.0` in `package.json` to satisfy `vite@8.4.0` (`peerOptional esbuild@"^0.27.0 || ^0.28.0"`) and `tsx@4.23.15` (`esbuild@~0.28.0`), ensuring clean `npm install` on Windows, macOS, and Linux.
- **Localhost startup URL & Express 4 SPA fallback (`server.ts`)**:
  - Updated startup log to print `http://localhost:3000` (with `0.0.0.0:3000` as the bind address) so Windows browsers open `http://localhost:3000` directly instead of `http://0.0.0.0:3000`.
  - Fixed production SPA fallback route from Express 5 `/{*splat}` syntax to Express 4 `*` wildcard syntax (`app.get('*', ...)`).
  - Added `PORT` environment fallback defaulting to `3000`.
- **Cross-platform `clean` script (`package.json`)**: Replaced Unix-only `rm -rf` with `fs.rmSync` in Node.js so `npm run clean` works on Windows CMD/PowerShell as well as macOS/Linux.
- **GitHub & Environment Hygiene**:
  - Updated `.gitignore` to exclude `dev-dist/`, `logs/`, and `*.tsbuildinfo` alongside `node_modules/`, `dist/`, `*.log`, and `.env*` (keeping `.env.example`).
  - Excluded `dev-dist` from `tsconfig.json`.
  - Populated `.env.example` with `APP_URL`, `VITE_SERVER_URL`, `ANDROID_PACKAGE_NAME`, and `ANDROID_SHA256_FINGERPRINT` placeholders.
