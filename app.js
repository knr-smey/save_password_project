'use strict';

const API = 'api.php';
const IDLE_LOCK_MS = 5 * 60 * 1000;
const CLIPBOARD_CLEAR_MS = 30 * 1000;
const ITERATIONS = 600000;

const enc = new TextEncoder();
const dec = new TextDecoder();

let KEY = null;      // CryptoKey, memory only
let TOKEN = null;    // access token, memory only
let ITEMS = [];      // decrypted items, memory only
let idleTimer = null;

const $ = (id) => document.getElementById(id);

/* ---------- encoding ---------- */

function b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function unb64(str) {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

/* ---------- crypto ---------- */

async function deriveKey(password, saltB64) {
  const material = await crypto.subtle.importKey(
    'raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(saltB64), iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptJSON(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const blob = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))
  );
  return { iv: b64(iv), blob: b64(blob) };
}

async function decryptJSON(key, ivB64, blobB64) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(ivB64) }, key, unb64(blobB64)
  );
  return JSON.parse(dec.decode(plain));
}

function generatePassword(len = 20) {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_';
  const nums = crypto.getRandomValues(new Uint32Array(len));
  let out = '';
  for (let i = 0; i < len; i++) out += chars[nums[i] % chars.length];
  return out;
}

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/* ---------- api ---------- */

async function api(method, body) {
  const res = await fetch(API, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Vault-Token': TOKEN },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Server returned an unexpected response. Load the site in a browser tab first, then retry.');
  }
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

/* ---------- unlock ---------- */

async function unlock() {
  const err = $('lockerr');
  err.textContent = '';

  const token = $('token').value.trim();
  const master = $('master').value;

  if (!token) { err.textContent = 'Enter your access token.'; return; }
  if (!master) { err.textContent = 'Enter your master password.'; return; }

  TOKEN = token;
  const btn = $('unlock');
  btn.disabled = true;
  btn.textContent = 'Deriving key…';

  try {
    const data = await api('GET');
    KEY = await deriveKey(master, data.salt);

    if (data.verifier && data.verifier.blob) {
      try {
        await decryptJSON(KEY, data.verifier.iv, data.verifier.blob);
      } catch {
        KEY = null; TOKEN = null;
        err.textContent = 'Wrong master password.';
        return;
      }
    } else {
      const v = await encryptJSON(KEY, { v: 1 });
      await api('POST', { action: 'set_verifier', iv: v.iv, blob: v.blob });
    }

    ITEMS = [];
    for (const row of data.items) {
      try {
        const item = await decryptJSON(KEY, row.iv, row.blob);
        item.id = row.id;
        ITEMS.push(item);
      } catch {
        ITEMS.push({ id: row.id, name: '[unreadable entry]', broken: true });
      }
    }

    $('master').value = '';
    $('token').value = '';
    $('lock').style.display = 'none';
    $('vault').style.display = 'block';
    $('state').textContent = 'unlocked';
    $('state').classList.add('open');
    render();
    resetIdle();
  } catch (e) {
    KEY = null; TOKEN = null;
    err.textContent = e.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Unlock';
  }
}

function lock() {
  KEY = null;
  TOKEN = null;
  ITEMS = [];
  clearTimeout(idleTimer);
  $('list').textContent = '';
  $('vault').style.display = 'none';
  $('lock').style.display = 'block';
  $('state').textContent = 'locked';
  $('state').classList.remove('open');
  $('form').classList.remove('show');
  $('lockmsg').textContent = 'Vault locked. Enter your credentials to unlock.';
}

function resetIdle() {
  clearTimeout(idleTimer);
  if (KEY) idleTimer = setTimeout(lock, IDLE_LOCK_MS);
}

/* ---------- render ---------- */

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2600);
}

function render() {
  const list = $('list');
  const q = $('search').value.trim().toLowerCase();
  list.textContent = '';

  const shown = ITEMS.filter((i) =>
    !q ||
    (i.name || '').toLowerCase().includes(q) ||
    (i.username || '').toLowerCase().includes(q) ||
    (i.url || '').toLowerCase().includes(q)
  ).sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  $('empty').style.display = shown.length ? 'none' : 'block';
  $('empty').textContent = ITEMS.length ? 'Nothing matches that search.' : 'No entries yet.';
  $('count').textContent = ITEMS.length + (ITEMS.length === 1 ? ' entry' : ' entries');

  for (const item of shown) {
    const li = document.createElement('li');

    const row = document.createElement('div');
    row.className = 'row';

    const info = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = item.name || '(untitled)';
    const user = document.createElement('div');
    user.className = 'user';
    user.textContent = item.username || '—';
    info.appendChild(name);
    info.appendChild(user);

    const acts = document.createElement('div');
    acts.className = 'acts';

    const secret = document.createElement('div');
    secret.className = 'secret';
    secret.textContent = item.password || '';

    if (!item.broken) {
      const show = document.createElement('button');
      show.textContent = 'Show';
      show.addEventListener('click', () => {
        const on = secret.classList.toggle('show');
        show.textContent = on ? 'Hide' : 'Show';
      });

      const copy = document.createElement('button');
      copy.textContent = 'Copy';
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(item.password || '');
          toast('Password copied. Clipboard clears in 30 seconds.');
          setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), CLIPBOARD_CLEAR_MS);
        } catch {
          toast('Clipboard blocked. Use Show and copy manually.');
        }
      });

      const edit = document.createElement('button');
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => openForm(item));

      acts.appendChild(show);
      acts.appendChild(copy);
      acts.appendChild(edit);
    }

    const del = document.createElement('button');
    del.textContent = 'Delete';
    del.addEventListener('click', () => removeItem(item));
    acts.appendChild(del);

    row.appendChild(info);
    row.appendChild(acts);
    li.appendChild(row);
    li.appendChild(secret);
    list.appendChild(li);
  }
}

/* ---------- form ---------- */

let editingId = null;

function openForm(item) {
  editingId = item ? item.id : null;
  $('f-name').value = item ? (item.name || '') : '';
  $('f-user').value = item ? (item.username || '') : '';
  $('f-pass').value = item ? (item.password || '') : '';
  $('f-url').value  = item ? (item.url || '') : '';
  $('f-note').value = item ? (item.notes || '') : '';
  $('formerr').textContent = '';
  $('form').classList.add('show');
  $('f-name').focus();
}

function closeForm() {
  editingId = null;
  $('form').classList.remove('show');
  ['f-name', 'f-user', 'f-pass', 'f-url', 'f-note'].forEach((id) => { $(id).value = ''; });
}

async function saveItem() {
  const err = $('formerr');
  err.textContent = '';

  const name = $('f-name').value.trim();
  const password = $('f-pass').value;

  if (!name) { err.textContent = 'Enter a name for this entry.'; return; }
  if (!password) { err.textContent = 'Enter or generate a password.'; return; }

  const item = {
    name,
    username: $('f-user').value.trim(),
    password,
    url: $('f-url').value.trim(),
    notes: $('f-note').value.trim(),
  };

  const btn = $('savebtn');
  btn.disabled = true;

  try {
    const id = editingId || uuid();
    const { iv, blob } = await encryptJSON(KEY, item);
    await api('POST', { id, iv, blob });

    item.id = id;
    const idx = ITEMS.findIndex((i) => i.id === id);
    if (idx >= 0) ITEMS[idx] = item; else ITEMS.push(item);

    closeForm();
    render();
    toast('Saved.');
  } catch (e) {
    err.textContent = e.message;
  } finally {
    btn.disabled = false;
  }
}

async function removeItem(item) {
  if (!confirm('Delete "' + (item.name || 'this entry') + '"? This cannot be undone.')) return;
  try {
    await api('DELETE', { id: item.id });
    ITEMS = ITEMS.filter((i) => i.id !== item.id);
    render();
    toast('Deleted.');
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- export ---------- */

async function exportBackup() {
  try {
    const data = await api('GET');
    const payload = {
      format: 'vault-encrypted-backup',
      version: 1,
      exported_at: new Date().toISOString(),
      iterations: ITERATIONS,
      salt: data.salt,
      verifier: data.verifier,
      items: data.items,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vault-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
    toast('Backup downloaded. Still encrypted — keep the master password safe.');
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- wiring ---------- */

$('unlock').addEventListener('click', unlock);
$('master').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });
$('token').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('master').focus(); });

$('addbtn').addEventListener('click', () => openForm(null));
$('cancelbtn').addEventListener('click', closeForm);
$('savebtn').addEventListener('click', saveItem);
$('genbtn').addEventListener('click', () => { $('f-pass').value = generatePassword(); });
$('search').addEventListener('input', render);
$('exportbtn').addEventListener('click', exportBackup);
$('lockbtn').addEventListener('click', lock);

['click', 'keydown', 'mousemove'].forEach((ev) =>
  document.addEventListener(ev, resetIdle, { passive: true })
);

window.addEventListener('beforeunload', () => { KEY = null; TOKEN = null; ITEMS = []; });
