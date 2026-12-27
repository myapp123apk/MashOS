# Security Summary

**Reviewed Files**: 22 core server, frontend, configuration, and rules files
**Issues Resolved**: 14 fixed in code (4 items require follow-up / external configuration)

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Stored Script Injection in Live Docs | `src/core/collabManager.ts` | 211 | Shared collaborative document HTML was assigned directly to `#doc-editor.innerHTML` without sanitization, allowing scripts or event handlers in a shared doc to run in collaborators' sessions. | High | Fixed | Added a hardened shared `sanitizeRichHtml()` helper in `src/core/utils.ts` and applied it in both `collabManager.ts` and `docsApp.ts`. |
| Top-Level Proxy Origin Takeover | `server.ts` | 2005 | `/api/atlas/proxy` relied on iframe `sandbox` attributes on the client, so opening a proxied HTML URL directly in a browser tab could execute untrusted site scripts on the MashOS origin. | High | Fixed | Added a response-level `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups; frame-ancestors 'self'; object-src 'none'; base-uri 'none'` header on proxied HTML plus a 2048-char URL cap and SSRF audit logging. |
| Critical Vulnerable Build Dependency | `package.json` | 52 | `vite@8.3.2` had a critical remote code execution advisory and 6 other advisories on network-exposed dev servers; `ws` had a high DoS advisory. | Critical | Fixed | Upgraded `vite` to `^8.4.6` and `ws` to `^8.23.4` (`bun audit` dropped from 26 to 19 vulnerabilities; remaining items are transitive). |
| Active HTML/SVG File Uploads to Storage | `storage.rules`, `src/core/filesystem.ts` | 13, 717 | Firebase Storage rules allowed `text/html`, `image/svg+xml`, and `application/xml` uploads, creating stored script risk if opened directly from storage URLs. | High | Fixed | Restricted `storage.rules` to safe non-HTML/non-SVG MIME types, added path UID validation, and coerced active types to `text/plain` on VFS upload. |
| Permissive Firestore Rules Gaps | `firestore.rules` | 232, 1029, 1052 | Fallback `app_state` accepted arbitrary maps, `mashos_cloud` updates allowed `ownerId` reassignment, and `global_mass_chat` allowed changing structural metadata fields. | Medium | Fixed | Constrained fallback `app_state` (max 40 keys, forbidden sensitive/privilege keys), locked `ownerId` on `mashos_cloud` updates, and restricted `global_mass_chat` updates to message metadata only. Rules linted and deployed. |
| Session Cookie Clearing & Proxy HTTPS Detection | `server.ts` | 668, 683 | `/api/auth/session` did not parse comma-separated `X-Forwarded-Proto` values and `/api/auth/logout` cleared cookies without matching `secure`/`sameSite`/`partitioned` flags. | Medium | Fixed | Unified `isHttpsRequest()` parsing and matched cookie attributes during logout clearance. |
| Invalid Bearer Token Fallback | `server.ts` | 283 | `requireFirebaseAuth` and `requireProxyAuth` fell back to a cookie session even when an explicit `Authorization: Bearer` header failed verification. | Medium | Fixed | Explicitly invalid or empty `Bearer` tokens now immediately return `401` and log an `auth_failure` event. |
| CSRF Guard Behind Reverse Proxy | `server.ts` | 172 | `csrfOriginGuard` checked only `Host` without `X-Forwarded-Host`, risking proxy mismatches, and did not log blocked requests. | Low | Fixed | Updated `isAllowedOriginHeader()` to honor the first `X-Forwarded-Host` value alongside `Host` and added `csrf_blocked` audit logging. |
| Missing Per-User Rate Limits & AI Spending Caps | `server.ts`, `server/openrouterRoutes.ts` | 356, 295 | Rate limits keyed only on IP (no per-user UID keying, no `Retry-After`) and AI endpoints lacked hourly per-user usage caps. | Medium | Fixed | Keyed `rateLimit` on authenticated UID (IP fallback), emitted `Retry-After`, and enforced a 200-requests/hour per-user `aiQuotaGuard` on ATLAS and OpenRouter endpoints. |
| Unbounded WebSocket Message Rates | `server.ts` | 2763, 2956 | `/ws/wireless` and `/ws/atlas-live` checked frame size but had no per-connection message rate limit or rejection audit logging. | Medium | Fixed | Added per-connection sliding-window limits (120 msgs/10s wireless, 250 frames/10s live voice) and logged `ws_rejected`/`ws_rate_limited` events. |
| Raw Error Details & Missing Global Handler | `server.ts`, `server/mailRoutes.ts`, `server/openrouterRoutes.ts` | 2708, 580, 471 | Several 500/502 handlers echoed raw `err.message` text and there was no global API error handler for malformed JSON or oversized bodies. | Low | Fixed | Added safe generic error responses, server-side logging via `securityAudit.ts`, and a global Express error middleware returning safe 400/413/500 payloads. |
| Account Enumeration on Login & Reset | `src/core/auth.ts` | 1684, 1930 | Email login and password reset returned different messages for non-existent accounts vs wrong passwords. | Low | Fixed | Returned neutral responses for email sign-in errors and password resets while preserving username lookup guidance. |
| Missing Audit Logging, Cache-Control & Source Map Control | `server/securityAudit.ts`, `server/securityHeaders.ts`, `vite.config.ts`, `.gitignore` | 1, 101, 15, 10 | No structured backend security audit log existed, sensitive API responses lacked `Cache-Control: no-store`, unused `browserless.io` origins remained in CSP, source maps weren't explicitly disabled, and `.mash_vapid_keys.json` wasn't gitignored. | Medium | Fixed | Added redacted JSON audit logger, `no-store` headers on sensitive API routes, removed unused `browserless.io` CSP origins, set `build.sourcemap: false`, and added `.mash_vapid_keys.json` to `.gitignore`. |
| Unauthenticated Single-Doc Alias Lookup | `firestore.rules` | 1124 | `account_directory` allows unauthenticated single-document `get` (list is disabled) so username/MO-ID sign-in works across devices before auth. | Medium | Needs Follow-Up | Comment updated to reflect actual behavior; long-term fix requires moving username-to-email sign-in resolution behind a rate-limited backend endpoint or requiring email sign-in. |
| Remaining Transitive Dependency Advisories | `package.json` / `bun.lock` | — | 19 transitive advisories remain in `firebase` (`@grpc/grpc-js`, `re2js`, `websocket-driver`), `express` (`body-parser@1.20.8`, `qs@6.16.0`), `jspdf` (`dompurify@3.4.18`), `@google/genai` (`ws@8.22.0`), and `eslint` (`cross-spawn`, `minimatch`). | Medium | Needs Follow-Up | Direct packages upgraded safely; monitor upstream releases of `firebase`, `express`, `jspdf`, and `@google/genai` rather than forcing breaking major overrides. |
| External Cloud / Firebase / Key Settings | External Consoles | — | MFA, enforced email verification, Firebase App Check, Auth domain allowlists, HTTP-referrer restrictions on public Firebase/Maps browser keys, Cloud Run secret rotation, and republishing the shared preview URL cannot be configured from app code. | Medium | Needs Follow-Up | Configure in Firebase Console, Google Cloud Console, and AI Studio Secrets; republish app to apply live production headers on the shared URL. |
| Browser-Only AI App History & Memory | `src/apps/ai/*` | — | Independent AI apps work over `/api/openrouter/chat` with server-stored `OPENROUTER_API_KEY`; note that any client-cached settings/history live in the user's browser profile. | Low | Needs Follow-Up | Users on shared computers should always sign out via MashOS Logout (which clears local caches and revokes the server session cookie). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `server/openrouterRoutes.ts`, `server/mailRoutes.ts` | Private keys (`OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `MAPTILER_KEY`, `SESSION_SECRET`) remain strictly server-side in `process.env` and are absent from the built `dist/` bundle. |
| HTTP Security Headers | `server/securityHeaders.ts` | Emits `Content-Security-Policy` (`frame-ancestors 'none'` globally, `'self'` only on `/?vmSandbox=1` and `/api/atlas/proxy`), `X-Frame-Options`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, `X-DNS-Prefetch-Control: off`, `Cache-Control: no-store` on sensitive APIs, and `Strict-Transport-Security` on non-localhost HTTPS. |
| SSRF Protection | `server.ts` | `validateExternalUrl` and `requestPinnedExternal` reject non-HTTP(S) schemes, embedded credentials, `.internal`/`.local`, loopback/private/link-local/metadata IPs, and DNS rebinding across redirect hops, with a 5 MB response cap. |
| Authentication & Session Revocation | `server.ts` | Verifies Firebase RS256 ID tokens against Google public certs with audience/issuer/expiry checks; issues `HttpOnly`, HMAC-signed, `jti`-revocable proxy cookies (`mash_proxy_session`). |
| Database Isolation | `firestore.rules` | Default-deny safety net, strict `ownerUid` isolation on private subcollections, master-gated chat subcollections, and ESLint security-rules validation passing with zero errors (deployed via `DeployRules`). |

## PoC Verification

### Stored Script Injection in Collaborative Docs
#### Summary
| Field | Value |
|---|---|
| Issue Type | Stored Script Injection |
| Impact | High |
| Affected File | `src/core/collabManager.ts:211` |
| Test Scenario | A shared document containing `<img src=x onerror="alert(1)"><script>fetch('/api/auth/session')</script>` is opened or received via real-time sync in Docs. |

#### How It Was Fixed
Both initial load and live update handlers in `src/core/collabManager.ts` now pass document HTML through the hardened `sanitizeRichHtml()` helper in `src/core/utils.ts` before setting `editorEl.innerHTML`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Remote Firestore snapshot delivers `rec.content` to `collabManager.ts:211` / `215` | Untrusted HTML enters handler |
| 2 | `sanitizeRichHtml()` parses HTML via `DOMParser`, removes `<script>`, `<iframe>`, `<svg>`, `<math>`, `<style>`, forms, all `on*` attributes, `srcset`/`srcdoc`, and unsafe URLs/styles | Active markup stripped |
| 3 | Safe formatted HTML is assigned to `#doc-editor` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Shared collaborative documents can no longer inject executable scripts or event handlers into another user's MashOS session.

### Top-Level Origin Takeover via `/api/atlas/proxy`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Server-Side Content Sandboxing |
| Impact | High |
| Affected File | `server.ts:2005` |
| Test Scenario | A signed-in user opens `/api/atlas/proxy?url=https://example.com` directly as a top-level tab where client iframe `sandbox` attributes do not apply. |

#### How It Was Fixed
The server now attaches `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups; frame-ancestors 'self'; object-src 'none'; base-uri 'none'` directly to every proxied HTML response.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Browser requests `GET /api/atlas/proxy?url=...` | Auth verified via `requireProxyAuth` |
| 2 | URL length (<= 2048) and SSRF target rules run at `validateExternalUrl` | Private/metadata hosts rejected with `400` + `ssrf_blocked` log |
| 3 | Proxied HTML response returns with HTTP `CSP: sandbox allow-scripts allow-forms allow-popups` (without `allow-same-origin`) | Browser isolates page in an opaque origin without access to MashOS cookies or `localStorage` |

#### Conclusion
**Fix Verified** - Even if opened outside the MashOS iframe, proxied pages cannot read MashOS tokens or invoke same-origin APIs.

### SSRF, CSRF, Unauthenticated Access & Malformed Error Probes
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server Boundary Verification |
| Impact | High |
| Affected File | `server.ts`, `tests/security.test.ts` |
| Test Scenario | Automated live HTTP checks against `http://127.0.0.1:3000` sending cross-site `POST` requests, unauthenticated requests to protected APIs (including metadata SSRF URL), invalid Bearer tokens, invalid OpenRouter app IDs, and malformed JSON bodies. |

#### How It Was Fixed
Enforced `csrfOriginGuard`, strict `requireFirebaseAuth`/`requireProxyAuth` (no cookie fallback when explicit Bearer token fails), `aiQuotaGuard`, `rateLimit`, and a global Express error middleware.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cross-site `POST /api/auth/logout` with `Origin: https://evil.example.com` or `Sec-Fetch-Site: cross-site` | Blocked with `403` and logged as `csrf_blocked` |
| 2 | Unauthenticated requests to `/api/auth/session`, `/api/openrouter/chat`, `/api/atlas/chat`, `/api/atlas/web`, `/api/mail/profile`, `/api/atlas/proxy?url=http://169.254.169.254/...` | Blocked with `401` |
| 3 | `POST /api/openrouter/chat` with invalid `Bearer` token | Blocked with `401` and logged as `auth_failure` |
| 4 | `POST /api/openrouter/chat` with malformed JSON `{bad-json` | Returns `400 {"error":"Invalid JSON request payload."}` without stack trace |

#### Conclusion
**Fix Verified** - Live automated security checks confirmed all tested server boundaries reject malicious or unauthenticated requests safely.
