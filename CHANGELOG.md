# Changelog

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
