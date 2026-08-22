# Vault — Registration Flow

This project has **no traditional account registration** (no username, email,
or sign-up form). It is a single-user vault. "Registration" happens in two
parts:

1. **Server setup** — you configure an access token manually.
2. **First unlock** — the master password is *registered* by storing an
   encrypted verifier in the database. After this, the vault is bound to that
   password permanently.

---

## 1. Access token setup (manual, one time)

There is no API endpoint for this. You edit `api.php` directly:

```
openssl rand -base64 32        # run locally, paste into $TOKEN
```

`$TOKEN` in `api.php:10` acts as the only gate in front of every request.
Every API call must send it in the `X-Vault-Token` header (`app.js:82`).
Wrong tokens are rate-limited with progressive delays up to 10s
(`api.php:44-51`).

## 2. Database bootstrap (automatic)

On any successful request, `api.php` creates two tables if missing:

- `items`  — encrypted entries (`id`, `iv`, `blob_data`)
- `meta`   — key/value store holding `salt`, `verifier_iv`, `verifier_blob`

A random 16-byte salt is generated and stored on the **first GET** if not
present (`api.php:114-118`).

## 3. First unlock = master password registration

This is the real "register" step. Flow through the code:

```
User opens index.html
        │  enters access token + new master password
        ▼
app.js unlock()
        ├─ GET api.php            → returns salt + verifier + items
        ├─ deriveKey(master, salt)          app.js:35
        │     PBKDF2-SHA256, 600,000 iterations → AES-GCM-256 key
        │
        ├─ verifier missing?
        │       yes ──► encryptJSON(KEY, {v:1})           app.js:126
        │               POST {action:"set_verifier", iv, blob}
        │                    │
        │                    ▼
        │               api.php:139-147
        │                 ├─ verifier_blob already set? → 409 conflict
        │                 └─ else save iv+blob to meta table
        │
        └─ verifier exists? ──► decryptJSON(KEY, ...)
                                  ├─ success → correct password, continue
                                  └─ failure → "Wrong master password."
                                               KEY/TOKEN wiped from memory
```

### Key points

| Aspect | Detail |
|---|---|
| What proves the password | The verifier blob decrypts successfully only with the right key |
| Where the password goes | **Nowhere.** Only its derived key leaves memory as ciphertext |
| Confirmation step | None — first password entered wins |
| Recovery | Impossible by design; losing the password loses the data |
| Re-registration | Not possible without deleting the `meta` rows on the server |

## 4. Subsequent logins

After registration, every unlock follows the same path except the
`set_verifier` branch is skipped — the stored verifier is decrypted instead,
which is what validates the password before any entry is shown.

See `LOGIN_FLOW.md` for the full unlock/lock lifecycle.
