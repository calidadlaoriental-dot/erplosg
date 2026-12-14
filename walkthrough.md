# Security Summary

**Reviewed Files**: 13
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Plaintext PIN Exposure | `src/components/LoginView.tsx` | 252 | `demoPinHint` exposed every worker's personal PIN in a public quick-access list on the login screen, and `SignOffBlock` / `VerifyQualityModal` / `AdminModule` surfaced plaintext PIN hints to any role or browser session. | High | Fixed | Removed `demoPinHint` across types, seeds, storage, and UI; isolated recoverable PINs into an AES-GCM encrypted local vault and Firestore `pin_vault` accessible exclusively by `resp_calidad` (`RolePolicy.canViewPins`). |
| Missing Firestore Isolation for PIN Vault | `firestore.rules` | 76 | No dedicated role boundary separated `calidad`-only secrets from general `admin` (Dirección) or shop-floor roles in Firestore. | High | Fixed | Added `isObradorCalidadOnly(obradorId)` and hardened `/obradores/{obradorId}/pin_vault/{workerId}` rules so only verified Calidad accounts can read, write, or list PIN vault entries, and deployed rules. |
| Weak Static-Salt PIN Hashing & No Brute-Force Lockout | `src/services/domain.ts` | 105 | Worker PINs were hashed with a single shared static salt (`SHA-256`) and could be guessed without rate limiting on login or sign-off prompts. | Medium | Fixed | Upgraded `hashPin` to per-worker random 16-byte salted `PBKDF2-SHA256` (100,000 iterations), added constant-time `verifyPinHash`, blocked trivial sequential/repeated PINs (`isTrivialPin`), and enforced a 5-attempt / 30 s lockout in `AppccContext`. |
| Unauthenticated & Unbounded Backend Routes | `server.ts` | 305 | `/api/cloud/mirror`, `/api/erp/v1/status`, `/api/erp/v1/inbox*`, `/api/erp/webhook/dispatch`, `/api/erp/v1/auth/claim-key`, and `/api/erp/odoo/sync-bom` lacked server-verified Firebase ID token and Firestore membership checks. | High | Fixed | Added cryptographic `RS256` Firebase ID token verification plus Firestore REST membership/admin verification (`requireObradorMember`, `requireObradorAdmin`) and per-user rate limiting. |
| Auth Token Leakage in SSE URL | `server.ts` | 592 | The ERP inbox `EventSource` endpoint accepted the long Firebase ID token via the `?token=` query string, exposing bearer tokens in URL logs and browser history. | Medium | Fixed | Added `POST /api/erp/v1/inbox/stream-ticket` (returning a single-use 30-second opaque hex ticket) and updated `/api/erp/v1/inbox/stream` to validate and immediately invalidate `?ticket=`. |
| Secret Leakage in `localStorage`, Backups & Cloud Mirror | `src/services/storage.ts` | 126 | ERP passwords (`odooPassword`), proxy tokens, Supabase keys, `audit_log` events, and legacy PIN hints were persisted in `localStorage`, exported in JSON backups, or sent to `/api/cloud/mirror`. | Medium | Fixed | Added `sanitizeDatabaseForLocalStorage`, `sanitizeDatabaseForBackupExport`, and server-side `SENSITIVE_STRIP_KEYS` + `audit_log` filtering so credentials and plaintext PINs are stripped across local persistence, JSON downloads, and mirror syncs. |
| CSV Formula Injection | `src/services/storage.ts` | 280 | Record exports wrote unescaped cells starting with `=`, `+`, `-`, `@`, tab, or carriage return directly into CSV downloads. | Medium | Fixed | Added `neutralizeCsvCell` to prefix formula triggers with `'` while preserving valid negative temperature measurements such as `-18.4 °C`. |
| Missing Role & Confirmation Guards in Catalog Management | `src/context/AppccContext.tsx` | 1359 | Several catalog/config mutations and deletions lacked explicit `RolePolicy` guards or accidental-click confirmation modals, and `saveWorker` allowed non-Calidad admins to set PINs. | Medium | Fixed | Enforced `RolePolicy.canViewPins` for PIN assignment/rotation, `RolePolicy.canManageCatalog` / `RolePolicy.canAmendRecords` across context actions and `AdminModule` forms, and added in-app confirmation modals for deletions. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Dependency Audit | `package.json` | Audited lockfile dependencies (`bun audit`) with 0 known vulnerabilities reported across 441 packages. |
| SSRF Protection on ERP Bridges | `server.ts` | `validateExternalHttpUrl` (line 142) validates `http:`/`https:`, blocks credentials in URLs, checks DNS resolution, and rejects private, loopback, link-local, and metadata IP ranges with `redirect: 'manual'`. |
| Path Confinement & Atomic Writes | `server.ts` | `assertConfinedPath` (line 43) restricts local mirror, inbox, and API key storage under `.data` and writes via temporary files + `fs.renameSync`. |
| Security Response Headers | `server.ts` | Express disables `x-powered-by` and sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api/*`. |
| Firestore Rules Validation & Integrity | `firestore.rules` | Enforces verified email membership (`isEmailVerified()`), strict field allowlists (`hasOnly`), timestamp immutability, and regex/length bounds verified by ESLint (`npx eslint firestore.rules` with zero warnings or errors). |

---

## PoC Verification

### Plaintext PIN Leakage Across Non-Calidad Profiles
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Credential Exposure / Broken Access Control |
| Impact | High |
| Affected File | `src/components/modules/AdminModule.tsx:1827`, `firestore.rules:76`, `firestore.rules:455` |
| Test Scenario | A user signed in as `direccion`, `resp_produccion`, or a shop-floor operator opens `LoginView`, `SignOffBlock`, `Trabajadores y PIN`, or attempts to read `/obradores/obrador_ventilla/pin_vault/w_elena` directly via Firestore. |

#### How It Was Fixed
All plaintext PIN hints were removed from `Worker`, `LoginView`, `SignOffBlock`, and `VerifyQualityModal`. Worker PIN recovery was moved to a dedicated `pin_vault` collection protected by `isObradorCalidadOnly` in Firestore and an AES-GCM encrypted local vault (`appcc_calidad_pin_vault_v1`) unlocked only by Calidad.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-Calidad user views `Trabajadores y PIN` (`src/components/modules/AdminModule.tsx:107`) | `canViewPins` evaluates `RolePolicy.canViewPins(session)` (`src/services/domain.ts:185`), returning `false` whenever `session.id !== 'resp_calidad'`. |
| 2 | UI renders worker list and edit form (`src/components/modules/AdminModule.tsx:1980`, `src/components/modules/AdminModule.tsx:2185`) | The PIN input and reveal/copy buttons are omitted; the cell renders `Confidencial (solo Calidad)` and `pinVault` remains `{}` (`src/context/AppccContext.tsx:350`). |
| 3 | If a non-Calidad authenticated user (including `role: 'admin'`) calls `getDoc` on `/obradores/obrador_ventilla/pin_vault/w_elena` | `firestore.rules:456` invokes `isObradorCalidadOnly` (`firestore.rules:76`), which requires `isBootstrappedAdmin()` or `member.role == 'calidad'`. |
| 4 | Final result | **Blocked / Handled Safely** (UI never receives PINs and Firestore returns `PERMISSION_DENIED`). |

#### Conclusion
**Fix Verified** - Neither unauthenticated users, shop-floor operators, nor `direccion` (`admin`) can view, assign, or fetch worker PINs from UI, storage, or Firestore.

---

### Unauthenticated API Access & JWT-in-URL Exposure
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication / Bearer Token Exposure in URL |
| Impact | High |
| Affected File | `server.ts:305`, `server.ts:592`, `server.ts:600` |
| Test Scenario | An unauthenticated client calls `POST /api/erp/v1/auth/claim-key`, `POST /api/cloud/mirror`, or connects to `GET /api/erp/v1/inbox/stream?token=<jwt>`. |

#### How It Was Fixed
Every `/api/cloud/*`, `/api/erp/v1/status`, `/api/erp/v1/inbox*`, `/api/erp/webhook/*`, `/api/erp/odoo/*`, and `/api/odoo-proxy` endpoint now verifies the caller's Firebase ID token signature (`RS256`), audience, issuer, and Firestore membership/role before proceeding. The SSE stream exchanges the bearer token via `POST` for a single-use 30-second random ticket.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/erp/v1/auth/claim-key` arrives at `server.ts:545` | `requireObradorAdmin` (`server.ts:321`) runs `verifyFirebaseBearerToken(req)` (`server.ts:212`), finds no valid `Bearer` JWT, and returns `401`. |
| 2 | Valid `produccion` member attempts `POST /api/erp/v1/auth/claim-key` | `fetchObradorMemberRole` (`server.ts:270`) queries Firestore REST for `members/{uid}`, sees `role: 'produccion'`, and `server.ts:328` rejects with `403`. |
| 3 | Client requests `GET /api/erp/v1/inbox/stream?token=eyJ...` directly | Route handler at `server.ts:600` inspects only `req.query.ticket` against `streamTickets`, ignoring `token`, and rejects with `401`. |
| 4 | Authorized client requests `POST /api/erp/v1/inbox/stream-ticket` (`server.ts:592`) and opens SSE with `?ticket=...` | Server verifies ticket once (`server.ts:604`), deletes it immediately (`server.ts:608`), and opens the stream without any JWT in the URL. |

#### Conclusion
**Fix Verified** - Privileged server actions strictly require verified Firebase membership/admin roles and never transmit Firebase JWTs in query strings.

---

### Weak PIN Hashing & Online Guessing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Weak Cryptography / Missing Rate Limiting |
| Impact | Medium |
| Affected File | `src/services/domain.ts:105`, `src/context/AppccContext.tsx:303`, `src/context/AppccContext.tsx:819` |
| Test Scenario | An attacker attempts repeated sequential PIN guesses (`0000`–`9999`) on the `LoginView` keypad or operator signature prompt. |

#### How It Was Fixed
PINs are derived with random 16-byte salts and `PBKDF2-SHA256` (100,000 iterations), trivial PINs (`1234`, `1111`) are rejected on creation, and `loginWithPin`, `verifyRecordCalidad`, `unlockPinVaultWithPin`, and `addRecord` sign-offs enforce a 5-failure lockout timer.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User tries `saveWorker` with `newPin: "1234"` | `isTrivialPin("1234")` (`src/services/domain.ts:131`) matches sequential pattern and throws validation error (`src/context/AppccContext.tsx:1375`). |
| 2 | Attacker submits 5 wrong PINs on `loginWithPin('produccion', ...)` | Each mismatch invokes `registerPinFailure('login:produccion')` (`src/context/AppccContext.tsx:316`). |
| 3 | On the 5th failed attempt and subsequent attempts within 30 s | `assertPinNotLocked` (`src/context/AppccContext.tsx:303`) blocks execution before `verifyPinHash` runs, throwing a cooldown error. |

#### Conclusion
**Fix Verified** - PIN hashes resist precomputed rainbow-table attacks and brute-force guessing is throttled on every authentication and signature flow.

---

### CSV Formula Injection & Backup Secret Leakage
#### Summary
| Field | Value |
|---|---|
| Issue Type | Spreadsheet Formula Injection / Credential Leakage in Exports |
| Impact | Medium |
| Affected File | `src/services/storage.ts:148`, `src/services/storage.ts:280`, `src/components/modules/AdminModule.tsx:3271` |
| Test Scenario | A record containing `=CMD|' /C calc'!A0` in `obs` is exported to CSV, or an operator downloads a local JSON backup while `odooPassword` and `supabaseAnonKey` are populated in state. |

#### How It Was Fixed
`neutralizeCsvCell` escapes cells starting with `=`, `+`, `-`, `@`, tab, or CR (preserving negative temperatures like `-18.4 °C`), and `sanitizeDatabaseForBackupExport` strips ERP passwords, proxy tokens, Supabase keys, and legacy PIN hints prior to serialization.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `exportRecordsCsv` processes `obs = "=CMD|..."` (`src/services/storage.ts:346`) | Passes cell through `neutralizeCsvCell` (`src/services/storage.ts:280`). |
| 2 | Regex `/^[=+\-@\t\r]/` matches while `isNegativeNumeric` is `false` (`src/services/storage.ts:285`) | Prefixes value with `'` (`'=CMD|...`) so Excel/Sheets treats it strictly as literal text. |
| 3 | `handleExportJson` runs in `AdminModule` (`src/components/modules/AdminModule.tsx:3271`) | Calls `sanitizeDatabaseForBackupExport(db)` (`src/services/storage.ts:148`), clearing `odooPassword`, `proxyToken`, and `supabaseAnonKey`. |

#### Conclusion
**Fix Verified** - Exported CSV spreadsheets cannot trigger formula execution and exported JSON backups never contain ERP secrets or plaintext PINs.
