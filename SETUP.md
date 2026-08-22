# Vault — setup on ByetHost

A single-user password vault. Everything is encrypted in your browser before
it reaches the server. The server stores base64 blobs it cannot read.

---

## 1. Sign up

Register at byethost.com, create a hosting account, take the free `*.byet.org`
subdomain. SSL is automatic on their subdomains — a custom domain would mean
installing a certificate yourself.

Wait for the account to activate, then open the control panel.

## 2. Find out what your host supports

Upload `check.php` to your web root (usually `htdocs/`), visit it in a browser,
and note the output:

- `pdo_sqlite: bool(true)` → keep `api.php`, delete `api-mysql.php`
- `pdo_sqlite: bool(false)` → delete `api.php`, rename `api-mysql.php` to `api.php`
- `parent writable: bool(true)` → you can put the database above the web root

**Delete `check.php` after reading the output.**

## 3. Set your access token

Generate a long random string. In a terminal:

    openssl rand -base64 32

Open your `api.php` and replace the `$TOKEN` value with it. This is not your
master password — it's a gate so random scanners can't reach the endpoint.
Keep a copy; you type it once per unlock.

## 4a. If using SQLite

Create a folder `vaultdata/` as a **sibling** of `htdocs/`, not inside it:

    /
    ├── htdocs/          ← index.html, app.js, api.php, .htaccess
    └── vaultdata/       ← empty; PHP creates vault.sqlite here

If your host won't let you create folders above the web root, edit `$DB_PATH`
in `api.php` to the commented-out alternative and keep `.htaccess` in place.

## 4b. If using MySQL

Create a database in the control panel, then fill in `$DB_HOST`, `$DB_NAME`,
`$DB_USER`, `$DB_PASS` at the top of `api.php`.

## 5. Upload

Into `htdocs/`:

    index.html
    app.js
    api.php
    .htaccess

## 6. Turn on HTTPS

Confirm `https://yoursite.byet.org` loads with a valid certificate before you
enter anything real. The access token travels as a request header — without
TLS it is readable in transit.

## 7. Verify the database is unreachable

Try to open the database file directly in a browser:

    https://yoursite.byet.org/vaultdata/vault.sqlite

You want 403 or 404. If it downloads, stop and fix the path before continuing.

---

## First run

1. Load the site. Enter your access token and a master password.
2. The vault is empty, so this first password becomes *the* master password —
   there is no confirmation step and no way to recover it. Choose carefully.
3. Add one fake entry: `test / test / test123`.
4. **Close the browser completely.** Reopen, unlock, confirm it decrypts.

Only after that round-trip works should real credentials go in.

## Before you rely on it

- Export a backup and confirm the JSON file downloads.
- Try an intentionally wrong master password — you should see
  "Wrong master password", not a crash or garbage data.
- Add a second entry, delete the first, confirm the count is right.

## Ongoing

Click **Export backup** weekly. The file is still encrypted, so it's safe to
keep in cloud storage — but it's useless without your master password, and your
master password is useless without a backup. You need both.

Free hosts disappear. 000webhost shut down in 2024 and took sites with it.
The backup is what turns that from a catastrophe into an inconvenience.

---

## What this does not do

- **Autofill.** A website cannot fill forms on facebook.com — browsers block
  cross-origin scripting. That needs a browser extension, a separate project.
- **Account recovery.** The key is derived from your master password. Forget it
  and the data is unrecoverable. This is the design working correctly.
- **Protect against a malicious host.** The server sends you the JavaScript that
  does the decryption. A compromised host could serve modified code. Real
  password managers solve this with signed extensions.

Keep your existing password manager running in parallel for at least a month.
