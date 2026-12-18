# Security Summary

MashOS v1.8.0 has been audited and hardened across the backend Express server, Firestore data model and security rules, virtual filesystem, authentication/lock-screen lifecycle, desktop shell, and all built-in applications.

### Authentication & Credential Security
- Removed plaintext password storage from client localStorage and Firestore documents (`cloud_accounts`, `account_directory`, `public_profiles`). Authentication and lock-screen verification rely exclusively on Firebase Authentication.
- Enforced server-side RS256 Firebase ID Token verification (`requireFirebaseAuth`) on `/api/atlas/chat`, `/api/atlas/stream`, `/api/python/test`, `/api/python/run`, and `/api/auth/session`, plus signed HTTP-only proxy session cookies (`requireProxyAuth`) for `/api/proxy/*`.
- Isolated user-scoped browser storage keys (`docs`, `notes`, `calendar`, `stickyNotes`, `maps`, `snake`, `files` filesystem cache, and `appCloudStore`) under `filesystem.getUserKey()` to prevent cross-account data leakage when switching users on a shared device.
- Preserved the one-time legacy wipe guard flag (`mashos_v180_complete_fresh_start_v5`) in `/src/core/auth.ts`.

### Firestore Security Rules & Multi-Tenant Isolation
- Replaced permissive collections with default-deny catch-all rules, strict `isValidId()` document key validation, immutable `ownerUid`/`uid`/`senderUid` enforcement, strict key allowlists (`hasOnly` blocking `password`, `isAdmin`, or `role` injection), PII separation (`public_profiles` excludes `email` and credentials), and participant-gated messaging inside `/conversations/{convId}/messages/{msgId}`.
- Added single-document size and quota protections in `/src/core/filesystem.ts` along with strict user-key isolation and permanent Trash deletion persistence.

### Server-Side Request Forgery (SSRF), Sandboxing & XSS Protections
- Hardened `/api/proxy/browse`, `/api/proxy/probe`, and `/api/proxy/status` with strict protocol validation (`http:`/`https:` only), credential-free URL checks, private/loopback/metadata IP and DNS resolution blocking (`isRestrictedIp`, `BLOCKED_HOSTNAMES`), manual redirect hop inspection (`maxHops = 5`), response size caps (5 MB), per-IP rate limiting, and HTML-escaped fallback notices (`escapeHtml`).
- Restricted `server/python_test_runner.py` using Python AST import/call allowlists and OS resource limits (`RLIMIT_AS`, `RLIMIT_CPU`), running under a minimal scrubbed environment (`PATH`, `LANG`, `PYTHONIOENCODING`, `HOME`).
- Eliminated dynamic `eval` and `new Function` from application code (`/src/core/utils.ts` recursive-descent `evaluateMathExpression` replaces dynamic evaluation in calculator, spotlight, clock, shell, and spreadsheets; `/src/apps/codeEditorApp.ts` uses an opaque-origin `<iframe sandbox="allow-scripts">` execution sandbox without `allow-same-origin`).
- Eliminated browser native `alert`, `confirm`, `prompt`, and `window.open` across MashOS in favor of OS-native `osAlert`/`osConfirm`/`osPrompt` dialogs (`/src/core/osDialog.ts`), hidden-iframe document printing, and controlled in-OS navigation.
- Added strict URL and HTML sanitization (`escapeHTML`, `isSafeHttpUrl`, `isSafeImageUrl`, `sanitizeLinkUrl`, and `sanitizeDocHtml` / `DOMPurify` usage) across rich documents, Markdown/HTML conversion, viewers, media covers, chat avatars, task manager, diagnostics, maps, board exports, and SVG/data URL previews.

### Desktop, Window Manager & Application Lifecycle Stability
- Hardened keyboard shortcut, resize, animation frame, WebGL renderer (`dispose()`), Web Audio `AudioContext.close()`, interval, and AI turn timeout lifecycles across the desktop environment, launchers, productivity apps, viewers, and all built-in games (`carromApp`, `chessApp`, `minesweeperApp`, `pingpong3DApp`, `racer3DApp`, `snakeApp`, `solitaireApp`).
- Guarded global game and app keyboard handlers with `isScreenLockedOrAuth()` and active form-field focus checks so typing in dialogs, lock screens, or inputs never triggers unintended background actions.

---

## PoC Verification

All checks below were executed on the final workspace state prior to completion:

1. **Static Codebase Hygiene Sweep (`grep`)**:
   - Searched `src/` for `window.alert`, `window.confirm`, `window.prompt`, `window.open`, bare `alert(`/ `confirm(`/ `prompt(`, `new Function(`, `eval(`, `FlexOS`, and `FlexShell`.
   - Result: **0 matches** (`CLEAN: 0 matches`).

2. **TypeScript & Production Bundle (`npm run lint` / `npm run build`)**:
   - `vite build` transformed 1,982 modules and emitted `dist/index.html` and production assets with exit code `0`.
   - `tsc --noEmit` completed with 0 errors.

3. **Firestore Security Rules ESLint & Static Invariants**:
   - `npx eslint firestore.rules` completed with exit code `0` (`ESLINT OK`).
   - `npx tsx firestore.rules.test.ts` verified all static rule invariants and the 12 adversarial "Dirty Dozen" rule test definitions. Note: Live Firestore Emulator evaluation (`FIRESTORE_EMULATOR_HOST`) did not run because a local Firebase Emulator instance is not active in this container.

4. **Python Sandbox AST Policy Check (`server/python_test_runner.py`)**:
   - Valid `math` assertion + `print(16)` returned `{"success": true, "exitCode": 0, "stdout": "16\n"}`.
   - Restricted `import os` returned `{"success": false, "exitCode": 1, "stderr": "SecurityError: Sandbox policy blocked import of restricted module 'os'"}`.

5. **Live Express Server Authentication & Health Checks (Isolated Port `3456`)**:
   - `GET /api/health` returned `200 OK` (`{"status":"ok","hasGeminiKey":false,"os":"MashOS v1.8.0"}`).
   - Unauthenticated requests to `POST /api/atlas/chat`, `POST /api/atlas/stream`, `POST /api/python/test`, `POST /api/python/run`, `POST /api/auth/session`, `GET /api/proxy/probe`, `GET /api/proxy/status`, and `GET /api/proxy/browse` all returned **HTTP 401**.

6. **Core Security Utility Assertions (`src/core/utils.ts`)**:
   - `evaluateMathExpression` accurately evaluated valid arithmetic (`2 + 3 * 4 -> 14`, `(10 - 2) ^ 2 / 4 + 5 % 3 -> 18`, `-5 + 3.5 -> -1.5`) and threw on injection/malformed/division-by-zero inputs (`process.exit(1)`, `window.alert(1)`, `(1+2`, `1 / 0`).
   - Verified `isSafeHttpUrl`, `isSafeImageUrl` (allowing raster data URIs while rejecting `data:image/svg+xml` and `javascript:`), `sanitizeLinkUrl`, and `escapeHTML`.
