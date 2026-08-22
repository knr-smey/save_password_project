# Vault — Login Flow

Login here means **unlocking** the vault. There are no server-side sessions
or cookies: authentication is a static access token plus a client-derived
encryption key that lives only in browser memory.

---

## Inputs

| Field | Element | Purpose |
|---|---|---|
| Access token | `#token` (`index.html:102`) | Gate for every API call, sent as `X-Vault-Token` header |
| Master password | `#master` (`index.html:103`) | Derives the AES key; never sent anywhere |

Both inputs are `type="password"`, `autocomplete="off"`. Pressing Enter in
the token field jumps focus to the password field; Enter in the password
field submits (`app.js:372-373`).

## Sequence

```
unlock()                                            app.js:98
  │
  ├─ validate inputs (non-empty)
  ├─ TOKEN = token (memory only)
  │
  ├─ GET api.php                                    app.js:114
  │     server checks X-Vault-Token via hash_equals
  │     wrong token → progressive delay + 401       api.php:44-51
  │     response: { salt, verifier, items }
  │
  ├─ KEY = deriveKey(master, salt)                  app.js:35
  │     PBKDF2-SHA256 · 600,000 iterations · AES-GCM-256
  │
  ├─ decrypt verifier                               app.js:117-124
  │     success → password correct
  │     failure → "Wrong master password." / wipe KEY+TOKEN
  │
  ├─ decrypt every item blob → ITEMS[]              app.js:130-139
  │     undecryptable rows shown as "[unreadable entry]"
  │
  ├─ clear both input fields from the DOM
  ├─ swap #lock → #vault, state badge "unlocked"
  └─ render() + resetIdle()
```

## After unlock

- **Idle auto-lock** — any of `click`/`keydown`/`mousemove` resets a timer;
  5 minutes idle triggers `lock()` (`app.js:4`, `app.js:172-175`).
- **Manual lock** — "Lock now" button or page unload wipes `KEY`, `TOKEN`,
  and `ITEMS` immediately (`app.js:158-170`, `app.js:387`).
- **Clipboard** — copied passwords auto-clear after 30 seconds
  (`app.js:5`, `app.js:239`).

## Failure modes

| Symptom | Cause |
|---|---|
| "unauthorized" | Wrong access token; retries get progressively slower |
| "Wrong master password." | Verifier failed to decrypt — key discarded |
| "Server returned an unexpected response…" | Usually hitting `api.php` without loading the site over HTTP first (PHP not executed) |
| "[unreadable entry]" rows | Item encrypted under an older/different key |

## What never happens

- The master password is never transmitted, stored, or cached.
- The token is only ever in memory and request headers — no localStorage,
  no sessionStorage, no cookies.
- The server can never see plaintext entries; it stores base64 blobs.
