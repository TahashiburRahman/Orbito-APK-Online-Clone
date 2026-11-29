# Orbito 3D

A tactile 3D web and mobile strategy board game modeled after the **FlexiQ Orbito** board (`176 × 176 mm` rounded square geometry, directional teardrop slots, concentric counterclockwise outer 12-slot and inner 4-slot orbits, spring-hinged slot flaps, and central push plunger).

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
  - **Pass Phone**: Local 2-player match on the same device (works offline).
  - **VS (Online & Bot)**:
    - **VS Online**: Live random matchmaking queue over WebSockets (`/ws`).
    - **VS Bot**: Offline AI with **Easy**, **Medium**, and **Hard** (alpha-beta lookahead) tiers.
  - **Create Room**: Private 6-character room codes, shareable `?room=CODE` invite links, reconnect tokens, and alternating-color rematches.
- **Shop, Coins & Progression**
  - Earn **Orbito Coins** (`+60` win, `+30` draw, `+20` loss) and XP after every match.
  - **6 Antique Wood Board Skins**: Classic Terracotta, Ocean Blue, Forest Green (starters), plus Royal Walnut, Nordic Birch, and Obsidian Ash.
  - **6 Marble Skins**: Classic Glass (starter), Alabaster & Onyx, Pearl & Sapphire, Jade & Amber, Rose & Hematite, and Platinum & 24K Gold.
- **Audio, Haptics & Offline PWA / Android APK**
  - Procedural Web Audio SFX (marble tink, slide, mechanical ratchet orbit, win chime) and ambient melody with automatic background suspend on tab/app switch.
  - Optional vibration haptics on supported mobile devices.
  - Installable PWA with Workbox offline caching (`vite-plugin-pwa`) and Android APK readiness via TWA/PWABuilder or Capacitor.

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

## Project Structure

```text
├── server.ts                  # Express + WebSocket multiplayer server, health/config & TWA assetlinks
├── vite.config.ts             # Vite + Tailwind + VitePWA manifest & Workbox offline caching
├── capacitor.config.json      # Capacitor wrapper config pointing to dist/ for offline APK builds
├── index.html                 # Entry HTML with mobile viewport, theme-color, and iOS/Android tags
├── docs/screenshots/          # Gameplay and UI screenshots displayed in README.md
├── public/                    # PWA icons (192x192, 512x512, maskable 512x512, apple-touch-icon, SVG)
└── src/
    ├── App.tsx                # Root state coordinator, match lifecycle, audio/haptics/profile wiring
    ├── audio/SoundEngine.ts   # Procedural Web Audio SFX + ambient chord/bell pad
    ├── game/
    │   ├── types.ts           # Core game state and action types
    │   ├── rules.ts           # Counterclockwise orbit rules, legal moves, win/draw evaluation
    │   └── ai.ts              # Easy / Medium / Hard Orbito AI
    ├── network/
    │   ├── roomTypes.ts       # WebSocket protocol message schemas
    │   └── useOnlineRoom.ts   # Reconnecting WS room + random matchmaking hook (supports VITE_SERVER_URL)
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
    │   └── serverConfig.ts    # Hosted server URL resolution, health checks & room sessionStorage
    └── components/
        ├── AppErrorBoundary.tsx # React crash fallback with cache-reset & reload recovery
        ├── TitleScreen.tsx    # Top avatar/XP/coins bar, unified VS modal, room lobby, Shop tray
        ├── GameHud.tsx        # Turn indicators, supply pips, Orbit bar, reconnect/error banners
        ├── ShopModal.tsx      # Board & Marble skin store
        ├── SettingsDrawer.tsx # Skin quick-switch, audio/vibration toggles, GLB export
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
# Then open http://localhost:3000 in your browser (do not use http://0.0.0.0:3000)

# Type-check with TypeScript
npm run lint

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

| Variable | Purpose |
| --- | --- |
| `APP_URL` / `PUBLIC_SERVER_URL` | Public HTTPS origin used to generate `?room=CODE` invite links (`GET /api/config`). |
| `VITE_SERVER_URL` | Hosted backend origin baked into Web & Capacitor/WebView APK `dist/` builds so `VS Online` & `Create Room` connect to one shared server (also editable at runtime in **Settings → Online Server**). |
| `ANDROID_PACKAGE_NAME` | Android application ID (e.g. `com.orbito3d.app`) served at `/.well-known/assetlinks.json`. |
| `ANDROID_SHA256_FINGERPRINT` | Comma-separated SHA-256 signing certificate fingerprints for fullscreen TWA APK verification. |

---

## Building an Android APK

The project is pre-configured for both **Trusted Web Activity (TWA / PWABuilder)** and **Capacitor** APK packaging:

### Option A — Trusted Web Activity (TWA via PWABuilder or Bubblewrap)

Best when deploying the app on HTTPS so online multiplayer, auto-updates, and PWA assets work seamlessly:

1. Deploy the server (`npm run build && NODE_ENV=production npm start`) on an HTTPS domain.
2. Set `ANDROID_PACKAGE_NAME` and `ANDROID_SHA256_FINGERPRINT` in your server environment so `https://<your-domain>/.well-known/assetlinks.json` verifies fullscreen launch (no Chrome URL bar).
3. Package via [PWABuilder](https://www.pwabuilder.com/) or Bubblewrap CLI:
   ```bash
   npx @bubblewrap/cli init --manifest="https://<your-domain>/manifest.webmanifest"
   npx @bubblewrap/cli build
   ```
4. Install or sign the generated `app-release-signed.apk`.

### Option B — Offline Standalone APK (Capacitor + Android Studio)

Best for an offline-capable standalone APK containing the bundled `dist/` assets (`Pass Phone`, `VS Bot`, `Shop`, and 3D board work with zero network):

1. Build the production bundle (optionally set `VITE_SERVER_URL=https://<your-hosted-server>` so `VS Online` also works from inside the APK):
   ```bash
   VITE_SERVER_URL="https://<your-hosted-server>" npm run build
   ```
2. Initialize Capacitor Android once (`capacitor.config.json` is already configured with `webDir: "dist"`):
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```
3. Build the APK via Android Studio (`npx cap open android`) or Gradle:
   ```bash
   cd android && ./gradlew assembleRelease
   ```
