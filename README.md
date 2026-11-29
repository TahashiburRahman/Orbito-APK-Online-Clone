# Orbito 3D

A tactile 3D web and Android strategy board game modeled after the **FlexiQ Orbito** board (`176 × 176 mm` rounded square geometry, directional teardrop slots, concentric counterclockwise outer 12-slot and inner 4-slot orbits, spring-hinged slot flaps, and central push plunger).

---

## Screenshots

### Gameplay & 3D Board

| Title Screen (3D Interactive Board) | Classic Terracotta — 3D Isometric Gameplay | Ocean Blue — Top-Down View |
| :---: | :---: | :---: |
| ![Title Screen](docs/screenshots/title-screen.png) | ![Gameplay 3D View](docs/screenshots/gameplay-board.png) | ![Gameplay Top-Down Ocean Blue](docs/screenshots/gameplay-topdown.png) |

### Menus & Customization UI

| Unified VS Match (Online & Bot) | Skin Shop (Boards & Marbles) | Settings & 3D `.glb` Export |
| :---: | :---: | :---: |
| ![VS Match Modal](docs/screenshots/vs-modal.png) | ![Shop UI](docs/screenshots/shop-ui.png) | ![Settings Drawer](docs/screenshots/settings-drawer.png) |

---

## Features

- **Authentic 3D Square Orbito Board (`Three.js` / WebGL2)**
  - Real-world `176 × 176 mm` scale (`1 scene unit = 30 mm`), raised perimeter rails with embossed `FLEXIQ.` / `ORBITO` markings, separated outer (12-slot) and inner (4-slot) orbital channels, directional teardrop ("eyedrop") pockets with spring-loaded hinge flaps, and a clickable central push button.
  - Real-time **`.glb` export** from Settings (`Export 3D Board`).
  - Camera drag-orbit, zoom, and quick **3D / Top-Down** camera toggle.
- **Game Modes**
  - **Pass Phone**: Local 2-player match on the same device (works 100% offline).
  - **VS (Online & Bot)**:
    - **VS Online**: Live random matchmaking queue running on **Firebase Mini Server** (Cloud Firestore + Google Auth) or your **Dedicated Node/WebSocket Server** (`server.ts`).
    - **VS Bot**: Offline AI with **Easy**, **Medium**, and **Hard** (alpha-beta lookahead) tiers.
  - **Create Room & Join Room**: Private 6-character room codes, shareable invite links (`/?room=CODE` on Firebase or `/join/:code` on Dedicated Server), **Share on WhatsApp**, copy buttons, auto-reconnect, and alternating-color rematches.
- **Dual Online Backend (Pitch Mode → Company Server)**
  - **Firebase Mini Server (Default on Web)**: Zero dedicated server VM required — uses Google Cloud Firestore (`ai-studio-orbito3d-...`) + Google Sign-In so you can demo live multiplayer to your boss or team on the Spark free tier immediately.
  - **Dedicated Node/WS Server (`server.ts`)**: Full Express + WebSocket authoritative server preserved side-by-side (`Settings → Online Server → Dedicated Server`) for instant migration once your company server is provisioned.
- **Shop, Coins & Progression**
  - Earn **Orbito Coins** (`+60` win, `+30` draw, `+20` loss) and XP after every match.
  - **6 Antique Wood Board Skins**: Classic Terracotta, Ocean Blue, Forest Green (starters), plus Royal Walnut, Nordic Birch, and Obsidian Ash.
  - **6 Marble Skins**: Classic Glass (starter), Alabaster & Onyx, Pearl & Sapphire, Jade & Amber, Rose & Hematite, and Platinum & 24K Gold.
- **Audio, Haptics, PWA & Standalone Android APK**
  - Procedural Web Audio SFX (marble tink, slide, mechanical ratchet orbit, win chime) and ambient melody with automatic background suspend on tab/app switch.
  - Native Android project (`android/`) built with Capacitor (`com.orbito3d.app`, Android 9.0+ / SDK 28), hardware back button, immersive edge-to-edge UI, `@capacitor/haptics`, `@capacitor/share`, Android App Links, and offline asset bundling (`Orbito-3D.apk`).

---

## How to Play

1. **Step 1 — Place or Move**:
   - Place one of your 8 marbles into any empty teardrop slot, **or** *(from Turn 2 onward)* slide one opponent marble into an orthogonally adjacent empty slot.
2. **Step 2 — Press Orbit**:
   - Tap the **ORBIT** button, click the 3D central plunger, or press `Space`/`Enter`.
   - Every marble on both the **12-slot outer orbit** and **4-slot inner orbit** advances **1 step counterclockwise** along the teardrop direction arrows.
3. **Win Condition & Tiebreaker**:
   - Align **4 marbles of your color** horizontally, vertically, or diagonally *after* the orbit completes.
   - If all 16 slots fill with no winner, players alternate up to 5 final Orbit presses (10 total) before a Draw.

---

## Firebase Mini Server Architecture & Setup (Pitch Mode)

Orbito 3D includes a complete **Firebase Firestore + Google Authentication** multiplayer backend alongside `server.ts`, making it ready for company pitches and 10+ concurrent demo players with zero VM maintenance.

### What Was Added for Firebase

| File | Purpose |
| --- | --- |
| `firebase-applet-config.json` | Public Firebase Web SDK client configuration (`projectId`, `apiKey`, `firestoreDatabaseId`, `authDomain`). Note: Firebase Web API keys are public client identifiers (not private Admin secrets), protected by `firestore.rules`. |
| `firebase-blueprint.json` | JSON Schema Blueprint IR defining `/rooms/{roomCode}` and `/matchmaking/{userId}` document shapes and constraints. |
| `firestore.rules` | Hardened Firestore Security Rules enforcing Google-verified auth, default-deny safety net, bounded 16-cell board arrays, strict field allowlists (`hasOnly`), active-turn ownership checks, monotonic `actionSeq`, terminal win locks, 2-player swapped-seat rematches, and atomic `getAfter()` matchmaking transactions. |
| `eslint.config.mjs` | ESLint flat config using `@firebase/eslint-plugin-security-rules` to validate `firestore.rules` syntax and security patterns. |
| `security_spec.md` | Security invariants and 12 adversarial ("Dirty Dozen") payload cases audited against `firestore.rules`. |
| `src/firebase/firebaseClient.ts` | Firebase SDK bootstrap (`getFirestore(app, firebaseConfig.firestoreDatabaseId)`), startup `testConnection()`, `signInWithPopup` Google Auth helpers, and structured `handleFirestoreError` / quota & offline error formatters. |
| `src/network/firebaseRoomService.ts` | Transactional Firestore multiplayer engine: private room create/join/lookup, `onSnapshot` live sync, matchmaking queue pairing, turn & Orbit validation (`src/game/rules.ts`), presence tracking, and alternating-color rematches. |
| `src/network/useOnlineRoom.ts` | Unified hook switching cleanly between **Firebase Mini Server** and **Dedicated WS Server (`server.ts`)**. |

### How Firebase Pitch Multiplayer Works

1. **Web Default (`Firebase Mini`)**: On Web/PWA builds, Orbito 3D defaults to **Firebase Mini Server** (configurable anytime in **Settings → Online Server**).
2. **Google Sign-In (`signInWithPopup`)**: When clicking **Create Room**, **Join Room**, **VS Online**, or opening a room invite link, players sign in with Google once.
3. **Shareable Pitch Links**: Creating a room writes `/rooms/{CODE}` in Cloud Firestore and generates a shareable `https://<your-app-origin>/?room=CODE` link (automatically using the public Shared App URL if hosted from a private preview). Both players share the same Cloud Firestore project in real time.
4. **Matchmaking & Room Lifecycle**:
   - **VS Online** pairs two players via an atomic Firestore transaction across `/matchmaking/{uid}` and `/rooms/{CODE}`.
   - **Every Turn & Orbit** uses `runTransaction` + `src/game/rules.ts` + Firestore rules validating active turn player UID and `actionSeq + 1`.
   - **Rematch** swaps White/Black seats atomically once both players tap Rematch.
5. **Quota & Scale (Spark Free Tier)**:
   - Firestore Spark free tier covers demo/pitch traffic comfortably for 10+ players. If a daily Spark limit is ever reached, the UI shows an explicit explanation and upgrade link, or you can immediately flip **Settings → Online Server → Dedicated Server**.
   - *(Note for Android APK)*: Because Android WebViews block browser Google Sign-In popups by default, keep **Dedicated Server (`server.ts`)** as the default for standalone `Orbito-3D.apk` builds or deploy `server.ts` on Cloud Run once your company approves server hosting!

### Setting Up or Modifying Firebase Rules Yourself

If you modify `firestore.rules` or deploy to your own Firebase project:

```bash
# 1. Install dependencies (includes @firebase/eslint-plugin-security-rules)
npm install

# 2. Lint firestore.rules for syntax & security errors
npx eslint firestore.rules

# 3. (If deploying via Firebase CLI to your own project)
npm install -g firebase-tools
firebase login
firebase use <your-firebase-project-id>
firebase deploy --only firestore:rules
```

*(Ensure **Google** sign-in provider is enabled in Firebase Console → Authentication → Sign-in method, and your Web domain is added under **Authorized domains**.)*

### Switching to a Dedicated Company Server Later

When your boss approves dedicated infrastructure, zero code rewrite is required:

1. Deploy `server.ts` (Dockerfile included) to Cloud Run, Fly.io, Railway, or a company VPS.
2. Either:
   - Tap **Settings → Online Server → Dedicated Server** inside the app and enter `https://your-company-server.com`, **or**
   - Build Web / `Orbito-3D.apk` with `VITE_SERVER_URL=https://your-company-server.com`.

---

## Project Structure

```text
├── server.ts                  # Express + WebSocket multiplayer server, /join/:code SSR, assetlinks & health
├── firebase-applet-config.json # Firebase public client SDK config
├── firebase-blueprint.json    # Firestore data schema blueprint IR
├── firestore.rules            # Hardened Firestore security rules for rooms & matchmaking
├── eslint.config.mjs          # ESLint config validating firestore.rules
├── security_spec.md           # Firestore invariants & adversarial test spec
├── vite.config.ts             # Vite + Tailwind + VitePWA manifest & Workbox offline caching
├── capacitor.config.json      # Capacitor Android config (com.orbito3d.app, dist/)
├── Dockerfile                 # Multi-stage container image for dedicated company Node/WS server
├── .github/workflows/build-android.yml # Zero-secret CI workflow building Orbito-3D.apk
├── android/                   # Complete Capacitor Gradle project (minSdk 28, icons, splash, App Links)
├── docs/screenshots/          # Gameplay and UI screenshots displayed in README.md
├── public/                    # PWA icons (192x192, 512x512, maskable 512x512, apple-touch-icon, SVG)
└── src/
    ├── App.tsx                # Root state coordinator, Capacitor lifecycle/back-button, WebGL recovery
    ├── firebase/
    │   └── firebaseClient.ts  # Firebase app/auth/firestore init, testConnection, structured error handler
    ├── audio/SoundEngine.ts   # Procedural Web Audio SFX + ambient chord/bell pad
    ├── game/
    │   ├── types.ts           # Core game state and action types
    │   ├── rules.ts           # Counterclockwise orbit rules, legal moves, win/draw evaluation
    │   └── ai.ts              # Easy / Medium / Hard Orbito AI
    ├── network/
    │   ├── roomTypes.ts       # Shared RoomSnapshot & WebSocket protocol message schemas
    │   ├── firebaseRoomService.ts # Transactional Firestore rooms & matchmaking implementation
    │   └── useOnlineRoom.ts   # Unified Firebase Mini Server + Dedicated WS Server hook
    ├── pwa/
    │   ├── PWAInstallButton.tsx
    │   ├── OfflineIndicator.tsx
    │   ├── usePWAInstall.ts
    │   └── useOnlineStatus.ts
    ├── three/
    │   ├── OrbitoScene.ts     # Three.js board, teardrop cutouts, hinge flaps, marbles, confetti, GLB export
    │   ├── boardLayout.ts     # 176x176mm coordinates and counterclockwise slot flow angles
    │   ├── boardTextures.ts   # Procedural antique wood albedo/bump/roughness CanvasTextures
    │   ├── boardThemes.ts     # 6 board skin palettes & live material switching
    │   ├── marbleSkins.ts     # 6 marble PBR skins & mineral vein map generator
    │   └── proceduralTextures.ts # Tabletop wood, contact shadow, slot AO, rail decals
    ├── utils/
    │   ├── haptics.ts
    │   ├── playerProfile.ts   # LocalStorage profile, XP/levels, Orbito Coins, skin ownership
    │   ├── runtimeEnv.ts      # Web / PWA / Capacitor APK runtime detection & error formatting
    │   └── serverConfig.ts    # Backend mode preference, hosted server URL checks & session recovery
    └── components/
        ├── AppErrorBoundary.tsx # React crash fallback with cache-reset & reload recovery
        ├── TitleScreen.tsx    # Top avatar/XP/coins bar, unified VS modal, room lobby, Shop tray
        ├── GameHud.tsx        # Turn indicators, supply pips, Orbit bar, reconnect/error banners
        ├── ShopModal.tsx      # Board & Marble skin store
        ├── SettingsDrawer.tsx # Skins, audio/vibration toggles, Firebase/Server switcher, GLB export
        ├── StatsModal.tsx
        ├── RulesModal.tsx
        └── WinOverlay.tsx
```

---

## Development & Scripts

```bash
# Install dependencies
npm install

# Run full-stack dev server (Express + WebSocket + Vite middleware on port 3000)
npm run dev
# Open http://localhost:3000 in your browser (do not use http://0.0.0.0:3000)

# Type-check with TypeScript
npm run lint

# Validate Firestore security rules with ESLint
npx eslint firestore.rules

# Build production frontend bundle + PWA service worker into dist/
npm run build

# Run production server (serves dist/ + /api/* + /ws on port 3000)
# macOS / Linux:
NODE_ENV=production npm start
# Windows PowerShell:
# $env:NODE_ENV="production"; npm start
```

> **Local Browser URL**: `server.ts` binds to `0.0.0.0:3000` for LAN/container reachability, so always open **`http://localhost:3000`** in your browser (`0.0.0.0` is a bind address, not a valid browser URL on Windows). Verify the API health endpoint at `http://localhost:3000/api/health`.

### Environment Variables (`.env.example`)

*(Zero secrets are stored in git — copy `.env.example` to `.env` locally or configure via your cloud host.)*

| Variable | Purpose |
| --- | --- |
| `APP_URL` / `PUBLIC_SERVER_URL` | Public HTTPS origin used to generate `/join/:code` WhatsApp invite links (`GET /api/config`) when using Dedicated Server mode. |
| `VITE_SERVER_URL` | Optional public HTTPS backend URL baked into Web & Android APK `dist/` builds (`npm run build`). |
| `APK_DOWNLOAD_URL` / `GITHUB_REPO` | Optional release download URL shown on `/join/:code` for friends who do not have `Orbito-3D.apk` installed yet. |
| `ANDROID_PACKAGE_NAME` | Android package ID (`com.orbito3d.app`) served at `/.well-known/assetlinks.json`. |
| `ANDROID_SHA256_FINGERPRINT` | Comma-separated SHA-256 signing certificate fingerprints for verified Android App Links (`/join/:code`). |
| `ALLOWED_ORIGINS` | Optional extra browser origins allowed for CORS/WebSockets (`https://localhost` / `capacitor://localhost` are always allowed). |
| `DATA_DIR` | Optional writable folder path for persisting active WS room snapshots across restarts. |

---

## Building `Orbito-3D.apk` & Deploying Dedicated Server

The native Android project lives in `android/` (`com.orbito3d.app`, minimum Android 9.0 / SDK 28, fullscreen immersive, bundled `dist/` for 100% offline Pass Phone & VS Bot play).

### Where Is `Orbito-3D.apk`?

Because Java JDK / Android SDK build tools run in GitHub Actions or local Android Studio, the compiled `.apk` binary is **generated by the build pipeline** (never checked into git as a stale binary):

1. **GitHub Actions (No Secrets Required)**:
   - Push this repo to GitHub.
   - Open **Actions → Build Orbito 3D Android APK → Run workflow**.
   - *(Optional)* Enter your Cloud Run / company server URL in `server_url` and click **Run workflow**.
   - Download the **`Orbito-3D-APK`** artifact zip — inside is **`Orbito-3D.apk`**, ready to send via WhatsApp!
2. **Local Android Studio / Gradle**:
   ```bash
   npm run cap:sync
   cd android
   ./gradlew assembleRelease   # outputs android/app/build/outputs/apk/release/Orbito-3D.apk
   # or for quick debug testing:
   ./gradlew assembleDebug     # outputs android/app/build/outputs/apk/debug/Orbito-3D.apk
   ```

### Deploying the Dedicated Company Server (`server.ts` on Cloud Run)

```bash
gcloud run deploy orbito3d-server \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --port 3000 \
  --timeout 3600 \
  --max-instances 1 \
  --session-affinity \
  --set-env-vars "NODE_ENV=production,ANDROID_PACKAGE_NAME=com.orbito3d.app"
```

After deploying, set `PUBLIC_SERVER_URL` & `ANDROID_SHA256_FINGERPRINT` on the service so WhatsApp `/join/:code` App Links open `Orbito-3D.apk` directly on Android phones.
