import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'private_src');
const DOCS_DIR = path.join(ROOT, 'docs');
const PAGES_DIR = path.join(DOCS_DIR, 'p');

const ITERATIONS = 600000;

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { data += chunk; });
    process.stdin.on('end', () => resolve(data.replace(/\r?\n$/, '')));
    process.stdin.on('error', reject);
  });
}

function encryptUtf8(plaintext, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(passphrase, salt, ITERATIONS, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Web Crypto AES-GCM expects ciphertext || 16-byte auth tag concatenated
  const combined = Buffer.concat([ct, tag]);
  return {
    v: 1,
    iter: ITERATIONS,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ct: combined.toString('base64')
  };
}

function decryptUtf8(payload, passphrase) {
  const salt = Buffer.from(payload.salt, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const combined = Buffer.from(payload.ct, 'base64');
  const ct = combined.subarray(0, combined.length - 16);
  const tag = combined.subarray(combined.length - 16);
  const key = crypto.pbkdf2Sync(passphrase, salt, payload.iter || ITERATIONS, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

function loadExistingManifest(passphrase) {
  const idxPath = path.join(DOCS_DIR, 'index.html');
  if (!fs.existsSync(idxPath)) return [];
  const raw = fs.readFileSync(idxPath, 'utf8');
  const m = raw.match(/const PAYLOAD = (\{[\s\S]*?\});/);
  if (!m) return [];
  try {
    const manifest = JSON.parse(decryptUtf8(JSON.parse(m[1]), passphrase));
    return Array.isArray(manifest.pages) ? manifest.pages : [];
  } catch {
    return [];
  }
}

function collectHtmlFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectHtmlFiles(full, base));
    } else if (entry.isFile() && /\.html?$/i.test(entry.name)) {
      results.push({ full, rel: path.relative(base, full).replace(/\\/g, '/') });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel, 'zh-CN'));
}

function extractTitle(html, fallbackName) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (m && m[1].trim()) return m[1].replace(/\s+/g, ' ').trim();
  return fallbackName.replace(/\.html?$/i, '');
}

const COMMON_STYLE = `
:root{color-scheme:light dark;--bg:#eff4f3;--card:#ffffff;--ink:#132a2f;--muted:#5a7076;--line:#d4e0e0;--accent:#007a6b;--accent-ink:#ffffff;--err:#c23b2b}
@media(prefers-color-scheme:dark){:root{--bg:#0d1417;--card:#152024;--ink:#eaf2f2;--muted:#90a7ac;--line:#25373d;--accent:#2dd4bf;--accent-ink:#09201d;--err:#f87171}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:14px/1.6 "Segoe UI Variable Text","PingFang SC","Microsoft YaHei UI",sans-serif}
.center{min-height:100vh;display:grid;place-items:center;padding:20px}
.card{width:min(420px,100%);background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px 24px;box-shadow:0 8px 28px rgba(0,0,0,.06)}
.lock-badge{width:42px;height:42px;border-radius:10px;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent);display:grid;place-items:center;margin-bottom:14px}
h1{margin:0 0 6px;font-size:20px;line-height:1.3}
.sub{margin:0 0 18px;color:var(--muted);font-size:13px}
input[type=password]{width:100%;padding:11px 13px;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:15px}
input[type=password]:focus{outline:2px solid var(--accent);outline-offset:1px}
button.primary{width:100%;margin-top:12px;padding:11px 14px;border:none;border-radius:9px;background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:700;cursor:pointer}
button.primary:disabled{opacity:.6;cursor:wait}
.chk{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:12.5px;color:var(--muted);cursor:pointer;user-select:none}
.err{margin-top:10px;min-height:19px;font-size:12.5px;color:var(--err)}
.meta-foot{margin-top:14px;padding-top:12px;border-top:1px solid var(--line);font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between}
.vault{max-width:860px;margin:0 auto;padding:32px 20px 56px}
.v-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:22px;padding-bottom:16px;border-bottom:1px solid var(--line)}
.v-head h1{margin:0;font-size:22px}
.v-btn{padding:7px 13px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.v-btn:hover{border-color:var(--accent);color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}
a.item{display:flex;flex-direction:column;justify-content:space-between;gap:10px;padding:16px 18px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:inherit;text-decoration:none;transition:border-color .15s,transform .15s}
a.item:hover{border-color:var(--accent);transform:translateY(-1px)}
.item-title{font-weight:700;font-size:15px;line-height:1.45}
.item-meta{font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:8px}
.hidden{display:none!important}
`;

const DECRYPT_FN_JS = `
async function decryptPayload(payload, passphrase) {
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(payload.salt), iterations: payload.iter, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(payload.iv) }, key, b64(payload.ct));
  return new TextDecoder().decode(plain);
}
`;

const VAULT_FAVICON = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23007a6b'/%3E%3Crect x='17' y='29' width='30' height='22' rx='4' fill='none' stroke='%23ffffff' stroke-width='4.5'/%3E%3Cpath d='M23 29v-6a9 9 0 0 1 18 0v6' fill='none' stroke='%23ffffff' stroke-width='4.5' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='40' r='3' fill='%23ffffff'/%3E%3C/svg%3E">`;

function buildPageHtml(payload) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
${VAULT_FAVICON}
<title>Locked Page</title>
<style>${COMMON_STYLE}</style>
</head>
<body>
<div class="center">
  <div class="card">
    <div class="lock-badge" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
    </div>
    <h1>私密页面已加密</h1>
    <p class="sub">输入口令后将在本机浏览器内解密并渲染完整内容。</p>
    <form id="f">
      <input id="pw" type="password" autocomplete="current-password" placeholder="输入解锁口令" required autofocus>
      <label class="chk"><input id="keep" type="checkbox" checked>记住本次会话（关闭标签页自动清除）</label>
      <button id="btn" class="primary" type="submit">解密查看</button>
      <div id="err" class="err" role="alert"></div>
    </form>
    <div class="meta-foot"><span>AES-256-GCM · PBKDF2</span><a href="../index.html" style="color:inherit">返回目录</a></div>
  </div>
</div>
<script>
'use strict';
const PAYLOAD = ${JSON.stringify(payload)};
const SKEY = 'pp_vault_pass_v1';
${DECRYPT_FN_JS}
function injectVaultBar(html) {
  const icon = ${JSON.stringify(VAULT_FAVICON)};
  if (!/<link\\b[^>]*rel=["']?(?:shortcut\\s+)?icon["']?/i.test(html) && /<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, m => m + icon);
  }
  const bar = '<style id="pv-bar-css">@media print{#pv-bar{display:none!important}}#pv-bar{position:fixed;right:14px;bottom:14px;z-index:2147483647;display:flex;gap:6px;font:12.5px/1 "Segoe UI","PingFang SC",sans-serif}#pv-bar a,#pv-bar button{padding:7px 11px;border-radius:999px;border:1px solid rgba(0,0,0,.15);background:rgba(17,48,55,.9);color:#fff;text-decoration:none;cursor:pointer;backdrop-filter:blur(6px)}#pv-bar button:hover,#pv-bar a:hover{background:#007a6b}</style><div id="pv-bar"><a href="../index.html">← 返回目录</a><button type="button" onclick="sessionStorage.removeItem(\\'pp_vault_pass_v1\\');location.reload()">锁定</button></div>';
  return /<\\/body>/i.test(html) ? html.replace(/<\\/body>/i, bar + '</body>') : html + bar;
}
async function unlock(pw, save) {
  const btn = document.getElementById('btn'), err = document.getElementById('err');
  btn.disabled = true; btn.textContent = '解密中…'; err.textContent = '';
  try {
    const html = await decryptPayload(PAYLOAD, pw);
    if (save) sessionStorage.setItem(SKEY, pw);
    document.open();
    document.write(injectVaultBar(html));
    document.close();
  } catch (e) {
    sessionStorage.removeItem(SKEY);
    btn.disabled = false; btn.textContent = '解密查看';
    err.textContent = '口令不正确或密文校验失败，请重试。';
    document.getElementById('pw').focus();
  }
}
document.getElementById('f').addEventListener('submit', e => {
  e.preventDefault();
  unlock(document.getElementById('pw').value, document.getElementById('keep').checked);
});
const cached = sessionStorage.getItem(SKEY);
if (cached) unlock(cached, true);
</script>
</body>
</html>`;
}

function buildPortalHtml(payload) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
${VAULT_FAVICON}
<title>Personal Vault</title>
<style>${COMMON_STYLE}</style>
</head>
<body>
<div id="lockView" class="center">
  <div class="card">
    <div class="lock-badge" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
    </div>
    <h1>Personal Pages Vault</h1>
    <p class="sub">目录与所有页面均已在本地加密，口令仅在当前浏览器本地解密，不会上传网络。</p>
    <form id="f">
      <input id="pw" type="password" autocomplete="current-password" placeholder="输入保险箱口令" required autofocus>
      <label class="chk"><input id="keep" type="checkbox" checked>记住本次会话（关闭标签页自动清除）</label>
      <button id="btn" class="primary" type="submit">解锁目录</button>
      <div id="err" class="err" role="alert"></div>
    </form>
    <div class="meta-foot"><span>AES-256-GCM · 600k PBKDF2</span><span>Zero-Knowledge</span></div>
  </div>
</div>

<div id="vaultView" class="vault hidden">
  <div class="v-head">
    <div>
      <h1>已解锁 · 私密页面目录</h1>
      <div id="vSub" style="font-size:12.5px;color:var(--muted);margin-top:3px"></div>
    </div>
    <button id="lockBtn" class="v-btn" type="button">锁定并退出</button>
  </div>
  <div id="grid" class="grid"></div>
</div>

<script>
'use strict';
const PAYLOAD = ${JSON.stringify(payload)};
const SKEY = 'pp_vault_pass_v1';
${DECRYPT_FN_JS}
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function renderManifest(data) {
  document.getElementById('lockView').classList.add('hidden');
  document.getElementById('vaultView').classList.remove('hidden');
  document.getElementById('vSub').textContent = '共 ' + data.pages.length + ' 个私密页面 · 最近加密发布：' + data.builtAt;
  document.getElementById('grid').innerHTML = data.pages.map(p =>
    '<a class="item" href="p/' + esc(p.slug) + '.html">' +
      '<div class="item-title">' + esc(p.title) + '</div>' +
      '<div class="item-meta"><span>更新 ' + esc(p.updated) + '</span><span>' + esc(p.sizeKb) + ' KB</span></div>' +
    '</a>'
  ).join('');
}
async function unlock(pw, save) {
  const btn = document.getElementById('btn'), err = document.getElementById('err');
  btn.disabled = true; btn.textContent = '解密中…'; err.textContent = '';
  try {
    const json = await decryptPayload(PAYLOAD, pw);
    const data = JSON.parse(json);
    if (save) sessionStorage.setItem(SKEY, pw);
    renderManifest(data);
  } catch (e) {
    sessionStorage.removeItem(SKEY);
    btn.disabled = false; btn.textContent = '解锁目录';
    err.textContent = '口令不正确或数据校验失败，请重试。';
    document.getElementById('pw').focus();
  }
}
document.getElementById('f').addEventListener('submit', e => {
  e.preventDefault();
  unlock(document.getElementById('pw').value, document.getElementById('keep').checked);
});
document.getElementById('lockBtn').addEventListener('click', () => {
  sessionStorage.removeItem(SKEY);
  location.reload();
});
const cached = sessionStorage.getItem(SKEY);
if (cached) unlock(cached, true);
</script>
</body>
</html>`;
}

async function main() {
  const passphrase = await readStdin();
  if (!passphrase || passphrase.length < 6) {
    console.error('Error: Passphrase must be at least 6 characters.');
    process.exit(1);
  }

  const files = collectHtmlFiles(SRC_DIR);
  if (files.length === 0) {
    console.error(`Error: No .html files found in ${SRC_DIR}`);
    process.exit(1);
  }

  const existingPages = loadExistingManifest(passphrase);
  const localItems = files.map(({ full, rel }) => {
    const html = fs.readFileSync(full, 'utf8');
    const stat = fs.statSync(full);
    const title = extractTitle(html, path.basename(rel));
    return { full, rel, html, stat, title };
  });
  const localTitles = new Set(localItems.map(x => x.title));

  // Preserve remote-only encrypted pages whose title is not present in local private_src/
  const preservedPages = existingPages.filter(
    p => p && p.slug && !localTitles.has(p.title) && fs.existsSync(path.join(PAGES_DIR, `${p.slug}.html`))
  );
  const preservedSlugs = new Set(preservedPages.map(p => p.slug));

  fs.mkdirSync(DOCS_DIR, { recursive: true });
  fs.mkdirSync(PAGES_DIR, { recursive: true });
  for (const entry of fs.readdirSync(PAGES_DIR, { withFileTypes: true })) {
    if (entry.isFile()) {
      const slug = entry.name.replace(/\.html$/i, '');
      if (!preservedSlugs.has(slug)) fs.rmSync(path.join(PAGES_DIR, entry.name), { force: true });
    }
  }

  const manifestPages = [...preservedPages];
  for (const { html, stat, title } of localItems) {
    // Opaque random slug so filenames never leak metadata
    let slug = crypto.randomBytes(6).toString('hex');
    while (preservedSlugs.has(slug)) slug = crypto.randomBytes(6).toString('hex');
    const payload = encryptUtf8(html, passphrase);
    fs.writeFileSync(path.join(PAGES_DIR, `${slug}.html`), buildPageHtml(payload), 'utf8');
    manifestPages.push({
      slug,
      title,
      updated: stat.mtime.toISOString().slice(0, 10),
      sizeKb: (stat.size / 1024).toFixed(1)
    });
  }

  const now = new Date();
  const builtAt = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ');
  const manifestPayload = encryptUtf8(JSON.stringify({ builtAt, pages: manifestPages }), passphrase);

  fs.writeFileSync(path.join(DOCS_DIR, 'index.html'), buildPortalHtml(manifestPayload), 'utf8');
  fs.writeFileSync(path.join(DOCS_DIR, '.nojekyll'), '', 'utf8');
  fs.writeFileSync(path.join(DOCS_DIR, 'robots.txt'), 'User-agent: *\nDisallow: /\n', 'utf8');

  console.log(`Encrypted ${manifestPages.length} page(s) into docs/ (AES-256-GCM + 600k PBKDF2-SHA256).`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
