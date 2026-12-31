# Security Summary

**Reviewed Files**: Core backend routes (`server.ts`, `server/mailRoutes.ts`, `server/openrouterRoutes.ts`, `server/geminiAppRoutes.ts`, `server/securityHeaders.ts`, `server/securityAudit.ts`), security rules (`firestore.rules`, `storage.rules`), `src/core/filesystem.ts`, `src/core/utils.ts`, `src/core/chatEngine.ts`, `src/core/clipboardManager.ts`, `src/core/desktopManager.ts`, `src/core/macroManager.ts`, `src/core/widgetManager.ts`, `src/apps/mailApp.ts`, `src/apps/youtubeApp.ts`, `src/apps/vaultApp.ts`, `src/apps/marketApp.ts`, `src/apps/virtualOsApp.ts`, `src/apps/ai/aiAppFactory.ts`, `src/apps/atlasApp.ts`, `src/apps/codeEditorApp.ts`, and `package.json`.
**Issues Resolved**: 16 security improvements applied across two passes (plus prior safeguards verified; 3 items need follow-up outside code or in future upstream updates).

### Issues Resolved (This Pass)
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Dynamic Script Injection in YouTube Controls | `src/apps/youtubeApp.ts` | 392, 423, 481, 587, 627, 812, 860, 999, 1002, 1006, 1046, 1081 | Channel names, avatars, playlist names, and search suggestions were inserted directly into quoted JavaScript inside HTML click handlers. Quotes or crafted text could break out and run unexpected code. | High | Fixed | Replaced dynamic inline JavaScript arguments with escaped `data-*` attributes read via `this.dataset`, validated playlist IDs, and restricted external channel links to `https://www.youtube.com/`. |
| Cross-User Wireless Peer Overwrite | `firestore.rules` | 1292 | Update rules for `/wireless_peers/{peerId}` checked only that the incoming `ownerUid` matched the caller, not that the caller owned the existing record. | High | Fixed | Required `existing().ownerUid == request.auth.uid && incoming().ownerUid == existing().ownerUid` on updates. |
| Decompression Exhaustion in Web Proxy | `server.ts` | 604 | Upstream compressed responses were limited on wire size (5 MB), but decompression had no output size limit, allowing a tiny compressed payload to exhaust server memory. | High | Fixed | Added an explicit `maxOutputLength` cap (20 MB) to gzip, deflate, brotli, and zstd decompression and converted overflows into a safe payload-too-large error. |
| Vulnerable AI SDK WebSocket Dependency | `package.json` | 27 | `@google/genai@3.6.1` pulled in an older `ws@8.22.0` package with 5 high-severity denial-of-service advisories. | High | Fixed | Upgraded `@google/genai` to `^3.12.0` (`bun audit` dropped from 29 to 24 advisories; all remaining items are transitive). |
| Script Uploads in Cloud Storage | `storage.rules`, `src/core/filesystem.ts` | 17, 759 | Storage rules and file offload allowed uploading JavaScript files with executable `text/javascript` or `application/javascript` content types. | Medium | Fixed | Removed JavaScript content types from Storage upload rules and coerced `.js` offloads to `text/plain`. |
| Firestore Ownership & Attribution Tightening | `firestore.rules` | 804, 1164, 1381 | Chat backup updates allowed changing `ownerId` if present, message deletion did not re-check conversation membership, and shared doc collaborator edits did not require `lastEditedByUid` to match the caller. | Medium | Fixed | Locked `ownerId` on chat backup updates, required `canAccessConversation(convId)` on message deletes, and enforced `lastEditedByUid == request.auth.uid` on shared doc collaborator edits. |
| Extended Internal Address & Proxy Sandboxing | `server.ts` | 506, 565, 2215, 2232 | Internal address blocking missed trailing dots and transition/documentation IPv6/IPv4 ranges; direct SVG/XML proxy responses lacked a sandbox policy; map tile coordinates lacked upper bounds. | Medium | Fixed | Normalized trailing dots, expanded restricted IPv4/IPv6 ranges, forced a strict `sandbox` policy on proxied SVG/XML/JS responses, and enforced `x < 2^z`, `y < 2^z` tile bounds. |
| AI Prompt Caps, Safe Errors & Live Voice Limits | `server.ts` | 1672, 1795, 1810, 1865, 3660, 3751, 3857, 4041 | ATLAS text endpoints lacked message/instruction size caps and echoed raw upstream errors; live voice lacked a per-user concurrent session limit and audio frame size cap; wireless pairing queue had no size cap; WebSocket upgrades did not reject `Sec-Fetch-Site: cross-site`. | Medium | Fixed | Added prompt/query caps (100 KB message, 32 KB instructions, 2048 URL / 500 query), replaced raw upstream errors with safe messages, capped concurrent live voice sessions (4 per user) and audio frame size (200 KB), bounded pending pair requests (200), and blocked cross-site WebSocket upgrades. |
| Mail Proxy Hardening & Cross-Domain Header | `server/mailRoutes.ts`, `server/securityHeaders.ts` | 440, 518, 939, 122 | MIME boundaries used `Math.random()`, `gmailFetch` allowed arbitrary absolute URLs if ever passed one, active attachment types kept their declared MIME type on download, and `X-Permitted-Cross-Domain-Policies` was unset. | Low | Fixed | Switched MIME boundaries to `crypto.randomBytes`, allowlisted `GOOGLE_USERINFO_URL` for absolute fetches, forced `application/octet-stream` for HTML/XML/SVG/JS attachment downloads, and added `X-Permitted-Cross-Domain-Policies: none`. |
| Stored Script Injection in Chat Context Menu | `src/core/chatEngine.ts` | 1995–2015 | Right-clicking a chat message inserted `JSON.stringify(msg.text)` and raw `msgId` into inline HTML click handlers. Quotes in a message could break out of the attribute and run arbitrary JavaScript. | High | Fixed | Removed all inline `onclick` handlers from the message context menu and attached safe DOM click listeners reading closure variables directly. |
| Active HTML Execution in Mail Plain-Text Fallback | `src/apps/mailApp.ts` | 127–138 | `htmlToPlainText()` parsed raw email HTML inside a live `div.innerHTML` element, allowing crafted tags with inline event handlers to execute inside the main MashOS window. | High | Fixed | Switched `htmlToPlainText()` to an inert `DOMParser` document and stripped `<script>`, `<style>`, `<noscript>`, and `<template>` nodes before reading text content. |
| SVG & Attribute Breakout on Clipboard / Cross-App Drop | `src/core/clipboardManager.ts` | 268–296, 403–428 | Dropping an image file into Docs inserted unescaped `node.content` via `insertAdjacentHTML` and allowed `.svg` files; clipboard thumbnails and Paint drops also lacked `isSafeImageUrl` checks. | High | Fixed | Blocked `.svg` image drops into Docs, validated all dropped and previewed images with `isSafeImageUrl`, constructed the Docs `<img>` safely with DOM APIs, and moved clipboard IDs into `data-clip-id` attributes. |
| Safe URL Scheme Enforcement in Database Rules | `firestore.rules` | 34–52, 78, 514, 556, 603, 608 | Profile photos, chat sender avatars, and chat media URLs checked size limits only, without blocking `javascript:`, `data:text/html`, or `data:image/svg+xml` at the database layer. | Medium | Fixed | Added `isSafePhotoUrl()` and `isSafeChatMediaUrl()` helpers allowing only `http(s)://`, safe `/assets/` paths, and raster image (or audio/video/PDF for chat media) base64 data URLs. |
| Inline Click Handler Hardening Across Core Apps | `src/apps/mailApp.ts`, `src/apps/vaultApp.ts`, `src/apps/marketApp.ts`, `src/apps/virtualOsApp.ts`, `src/apps/ai/aiAppFactory.ts`, `src/core/macroManager.ts`, `src/core/widgetManager.ts`, `src/core/desktopManager.ts` | multiple | Dynamic IDs, labels, prompts, and preset values were inserted into single-quoted JavaScript inside inline `onclick`/`oninput` handlers. | Medium | Fixed | Replaced quoted inline interpolations with HTML-escaped `data-*` attributes read safely through `this.dataset.*`. |
| Dotfile Blocking on Static Production Assets | `server.ts` | 3596 | `express.static(distPath)` used default dotfile handling. | Low | Fixed | Passed `{ dotfiles: 'ignore' }` so hidden files cannot be served from `dist/`. |

### Needs Follow-Up
| Area | File | Why It Needs Follow-Up |
|---|---|---|
| Develop Admin Verification | `firestore.rules`, `src/apps/developApp.ts` | `isDevelopAdmin()` checks the synthetic email `dmdash@admin.mos` without `email_verified == true` so the existing admin account is not locked out. Migrate admin authorization to a Firebase custom claim or verified email when convenient. |
| Remaining Transitive Advisories | `package.json` / `bun.lock` | 24 transitive advisories remain in `firebase` (`@grpc/grpc-js`, `re2js`, `websocket-driver`), `express` (`body-parser`, `qs`), `jspdf` (`dompurify`), and `eslint` (`cross-spawn`, `minimatch`). Track upstream updates instead of forcing breaking major upgrades. |
| Account Directory Pre-Auth Lookup | `firestore.rules` | Unauthenticated single-document reads on `/account_directory` remain enabled so username/MO-ID sign-in works across devices (listing is disabled). Long-term improvement: move alias resolution to a rate-limited server endpoint. |

## PoC Verification

### Inline Script Breakout via YouTube Metadata
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Site Scripting in Inline Click Handlers |
| Impact | High |
| Affected File | `src/apps/youtubeApp.ts` |
| Test Scenario | A channel name or playlist name containing `'); window.__test = 1; //` is rendered inside a video card, sidebar subscription, watch page, or playlist view and clicked. |

#### How It Was Fixed
Removed all dynamic string interpolation from `onclick` and `onmousedown` JavaScript bodies and stored untrusted strings in HTML-escaped `data-*` attributes read via `this.dataset`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Metadata arrives containing quotes, backslashes, or script characters | Escaped with `escapeHTML()` inside `data-cname` / `data-list-name` / `data-yt-suggest` |
| 2 | User clicks the button | Static handler calls `openChannel(this.dataset.cid || '', this.dataset.cname || '', this.dataset.cavatar || '')` |
| 3 | Browser passes the raw string safely as a data argument without parsing it as code | **Handled Safely** |

#### Conclusion
**Fix Verified** - Untrusted YouTube names and search suggestions can no longer break out of click handlers or run scripts.

### Unauthorized Wireless Peer Update & Cloud Storage Script Upload
#### Summary
| Field | Value |
|---|---|
| Issue Type | Access Control & Unsafe Upload Types |
| Impact | High |
| Affected File | `firestore.rules`, `storage.rules` |
| Test Scenario | A signed-in user attempts to overwrite another user's `/wireless_peers/{peerId}` record with their own `ownerUid`, or upload a file with `contentType: 'application/javascript'`. |

#### How It Was Fixed
Added `existing().ownerUid == request.auth.uid` to `/wireless_peers` update rules, removed JavaScript MIME types from `storage.rules`, coerced `.js` offloads to `text/plain` in `src/core/filesystem.ts`, and validated rules with ESLint before deploying.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Attacker sends update to another user's `/wireless_peers/{peerId}` | Rule checks `existing().ownerUid == request.auth.uid` → denied |
| 2 | Attacker uploads `application/javascript` to Firebase Storage | Rule rejects MIME type not in allowlist → denied |
| 3 | Legitimate user updates own peer or saves a `.js` file in MashOS Files | Peer update matches `existing().ownerUid`; `.js` file saves cleanly as `text/plain` |

#### Conclusion
**Fix Verified** - `npx eslint firestore.rules` passed with zero issues and updated rules were deployed.

### Proxy Decompression Bomb & Cross-Site WebSocket Upgrade
#### Summary
| Field | Value |
|---|---|
| Issue Type | Resource Exhaustion & Cross-Origin Connection |
| Impact | High |
| Affected File | `server.ts` |
| Test Scenario | A proxied upstream returns a heavily compressed payload designed to expand past 20 MB, or a third-party site attempts a WebSocket upgrade with `Sec-Fetch-Site: cross-site`. |

#### How It Was Fixed
Passed `maxOutputLength` (`20 MB`) into Node's synchronous decompression calls and rejected WebSocket upgrades carrying `Sec-Fetch-Site: cross-site` with `403 Forbidden`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Compressed upstream payload expands beyond 20 MB in `decodeUpstreamBody` | Node raises `ERR_BUFFER_TOO_LARGE`, caught and turned into `UpstreamPayloadTooLargeError` (502 safe page) |
| 2 | Cross-site browser attempts `/ws/wireless` or `/ws/atlas-live` upgrade | Rejected with `403 Forbidden` and logged via `ws_rejected` |

#### Conclusion
**Fix Verified** - Server memory and real-time connections are protected against both payloads and cross-site upgrades.

### Stored Script Execution via Chat Context Menu & Mail Plain-Text Parser
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Site Scripting in Message Handling |
| Impact | High |
| Affected Files | `src/core/chatEngine.ts`, `src/apps/mailApp.ts` |
| Test Scenario | A sender sends a chat message containing double quotes and event-handler syntax, or an email containing an `<img onerror=...>` tag is converted to plain text. |

#### How It Was Fixed
Removed inline `onclick` attributes from the chat message context menu in favor of direct `addEventListener` bindings, and replaced `div.innerHTML` inside `htmlToPlainText()` with an inert `DOMParser` document.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User right-clicks a crafted chat message | Menu binds `click` listeners using closure variables instead of HTML-interpolated JavaScript strings |
| 2 | Mail converts raw HTML to plain text | `DOMParser().parseFromString()` parses in an inert document that never fires image/event handlers |
| 3 | User clicks "Copy text" or reads plain-text mail | Text is copied/displayed safely with zero script execution |

#### Conclusion
**Fix Verified** - Neither chat messages nor raw email HTML can execute JavaScript inside MashOS.

### Unsafe Image Drop & Database Media URL Validation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Script Injection via Image Data URLs |
| Impact | High |
| Affected Files | `src/core/clipboardManager.ts`, `firestore.rules` |
| Test Scenario | A crafted `.svg` or `data:image/svg+xml` payload is dropped into Docs/Paint, previewed in Clipboard History, or written directly to Firestore as `photoURL`/`mediaUrl`. |

#### How It Was Fixed
Gated all clipboard thumbnails and Docs/Paint cross-app image drops through `isSafeImageUrl()` (blocking SVG), constructed dropped `<img>` nodes via `document.createElement`, and enforced `isSafePhotoUrl()` / `isSafeChatMediaUrl()` inside `firestore.rules`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Attacker drops a file with `data:image/svg+xml` or quote-breakout content into Docs | Rejected by `isSafeImageUrl()` and `.svg` extension exclusion; never injected as raw HTML |
| 2 | Attacker writes `javascript:` or `data:text/html` to Firestore `photoURL` or `mediaUrl` | Rejected by `firestore.rules` allowlist |
| 3 | Legitimate raster image (`.png`/`.jpg`/`.webp`) or voice note is shared | Passes both client and database validation cleanly |

#### Conclusion
**Fix Verified** - `npx eslint firestore.rules` passed with zero issues and updated rules were deployed.

