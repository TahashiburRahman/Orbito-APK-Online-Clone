# AGENT.md — Orbito 3D Engineering Guide

This file documents the architecture, invariants, and verification workflow for AI coding agents working on **Orbito 3D**.

---

## 1. Architecture Overview

- **Runtime**: Full-stack TypeScript app running Express + WebSocket (`ws`) in `server.ts` on port `3000`.
  - Development (`npm run dev`): `tsx server.ts` mounts Vite (`middlewareMode: true`, HMR disabled via `DISABLE_HMR=true`).
  - Production (`npm run build && NODE_ENV=production npm start`): Serves `dist/` from `server.ts` with SPA fallback.
- **Dual Online Multiplayer Backends (`src/network/useOnlineRoom.ts`)**:
  - **Firebase Mini Server** (`src/firebase/firebaseClient.ts`, `src/network/firebaseRoomService.ts`): Default on Web for team pitches; uses Google Sign-In (`signInWithPopup`) + Cloud Firestore transactions (`runTransaction`), live `onSnapshot` listeners, and `firestore.rules` (backed by `firebase-blueprint.json` + `eslint.config.mjs`).
  - **Dedicated Node/WS Server** (`server.ts`): Preserved side-by-side (`Settings → Online Server`) for Cloud Run / company server hosting and standalone `Orbito-3D.apk` builds.
- **Game Engine (`src/game/`)**: Pure, deterministic state machine shared identically by client (`App.tsx`, `ai.ts`, `firebaseRoomService.ts`) and authoritative WebSocket server (`server.ts`).
- **3D Renderer (`src/three/`)**: Vanilla Three.js (`OrbitoSceneController`) isolated inside a single `<div ref={mountRef} />` in `App.tsx`. UI overlays sit in sibling layers without `backdrop-filter`.
- **Client Persistence (`src/utils/playerProfile.ts`, `src/three/boardThemes.ts`)**: `localStorage` stores player nickname, XP, Orbito Coins, match stats, owned/equipped Board Skins, and owned/equipped Marble Skins.

---

## 2. Critical Invariants (Do Not Break)

1. **Counterclockwise Orbit Ring Parity**
   - `src/game/rules.ts` defines the authoritative 4×4 cell indices (`0..15`, row-major):
     - `OUTER_RING = [0, 4, 8, 12, 13, 14, 15, 11, 7, 3, 2, 1]`
     - `INNER_RING = [5, 9, 10, 6]`
   - `src/three/boardLayout.ts` (`getNextOrbitCell`, `getSlotFlowAngle`) and `src/three/OrbitoScene.ts` (`animateOrbitTransition`, title demo orbit) derive direction directly from `OUTER_RING` and `INNER_RING`. Never alter ring order in only one file.

2. **Server-Authoritative Online State**
   - `server.ts` validates every `room:action` and `room:orbit` using `applyPlaceMarble`, `applyMoveOpponentMarble`, and `applyOrbit`.
   - `App.tsx` tracks `prevOnlineStateRef` so `room:state` updates during an active match do **not** clobber local pause/modal UI state; it only initializes match state when entering `status === 'playing'` or when `actionSeq` resets to `0` on rematch.

3. **Three.js / WebGL Stability Rules**
   - **Never call `.computeTangents()` on non-indexed `ExtrudeGeometry`** (causes runtime attribute error).
   - Respect `this.isSoftwareGl` checks (disable shadows, antialias, damping, and switch to `afterDraw` fence loop under SwiftShader/software GL).
   - Keep `SRGBColorSpace` on albedo `CanvasTexture`s; keep bump/roughness maps linear.
   - Zero heap allocations inside `OrbitoSceneController.tick()` (reuse module-level `_vec3A`, `_vec3B`, `_rollAxis`, `_deltaQuat`, `_mat4`, `_quat`, `_scaleVec`, `_mouse`).
   - Dispose geometries, materials, textures, and clear `confettiTimerId` / `animTimerRef` / `winModalTimerRef` / `aiTimerRef` on reset or unmount.
   - `exportBoardGlb()` must strip non-board helper meshes (`SlotIndicator_*`, `CentralButtonOrbitReadyRing`) from cloned groups.
   - Keep `webglcontextlost` / `webglcontextrestored` handlers and `AppErrorBoundary` (`src/components/AppErrorBoundary.tsx`) intact so Web and Android WebView builds display actionable loading and recovery UI.

4. **PWA, Native Android APK (`android/`) & Deep Linking**
   - `vite.config.ts` generates the Web App Manifest and Workbox Service Worker (`devOptions.enabled: true`).
   - Keep `assets/aistudio/**` in `workbox.globIgnores` so chat reference PNGs are never precached into the offline APK bundle.
   - Keep `/api/`, `/ws`, `/.well-known/`, `/join`, and `/join/` in `workbox.navigateFallbackDenylist`.
   - `src/utils/serverConfig.ts` & `src/network/useOnlineRoom.ts` resolve a single hosted server origin (`localStorage` override → `VITE_SERVER_URL` → `window.location.origin`), send periodic JSON `ping`/`pong` heartbeats + background-resume probes, persist reconnect tokens across both `sessionStorage` and short-TTL `localStorage` for APK restarts, and build canonical `https://<domain>/join/<CODE>` WhatsApp invite links (blocking silent sharing of `localhost`, private LAN IPs, or `ais-dev-` preview hosts).
   - `server.ts` serves WebSocket `ping`/`pong` heartbeats (`30s`), atomic JSON room snapshots across graceful shutdowns, `/.well-known/assetlinks.json`, `/api/config` (`shareBaseUrl`, `apkDownloadUrl`), and the SSR mobile fallback landing page at `/join/:code`.
   - `android/` houses the full Capacitor Gradle project (`com.orbito3d.app`, `minSdkVersion = 28`, verified HTTPS App Links + `orbito://join/` custom scheme, immersive fullscreen `MainActivity.java`, and release signing outputting `Orbito-3D.apk` via `.github/workflows/build-android.yml`).

---

## 3. UI & Design Conventions

- **Colors & Typography**: CSS custom properties (`--orbito-accent`, `--orbito-accent-dark`, `--orbito-highlight`, `--orbito-bg`) are synced dynamically in `App.tsx` when equipping any of the 6 Board Skins.
- **No `window.alert` / `window.confirm` / `window.open`**: Use in-app modals/toasts (`TitleScreen`, `GameHud`, `ShopModal`).
- **Title Bottom Tray (`src/components/TitleScreen.tsx`)**: 5-slot layout (`Friends`, `Pass Phone`, `VS` [opens unified VS Online + VS Bot modal], `Create Room`, `Shop`).

---

## 4. Verification Checklist Before Finishing Changes

1. Run TypeScript check: `npm run lint` (`tsc --noEmit`) — must pass with 0 errors.
2. Run Firestore rules lint: `npx eslint firestore.rules` — must pass with 0 errors/warnings.
3. Run production build: `npm run build` (`vite build`) — must succeed and emit `dist/sw.js` and `dist/manifest.webmanifest`.
4. Confirm `server.ts` compiles/starts cleanly on port `3000` (`npm run dev`).
5. Verify no unused exports/imports or uncleaned timers were introduced.
