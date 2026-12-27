'use strict';
// Keeps data/ and uploads/ in the GitHub repo, so a redeploy starts from the
// real data instead of the snapshot baked into the image.
//
// Off unless GITHUB_TOKEN is set. Nothing else is required.
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const ROOT = __dirname;
const TOKEN = String(process.env.GITHUB_TOKEN || '').trim();
// Student data never goes in the code repo, which has to stay public for the
// host to build it. It mirrors into a separate private repo.
const REPO = String(
  process.env.GITHUB_DATA_REPO || 'yahiagad916-hue/Science-genius-data'
).trim();
const BRANCH = String(process.env.GITHUB_BRANCH || 'main').trim();
const ON = TOKEN.length > 20;

// Never synced: runtime secrets stay on the container only.
const SKIP = new Set(['data/secret.key', 'data/secret.key.tmp']);

const DIRS = ['data', 'uploads'];
let remoteShas = new Map();
let timer = null;
let running = false;
let queued = false;

function log(...a) {
  if (process.env.CLOUD_DEBUG === '1') console.log('[cloud]', ...a);
}

function request(method, endpoint, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = https.request(
      {
        method,
        hostname: 'api.github.com',
        path: endpoint,
        headers: Object.assign(
          {
            'User-Agent': 'science-genius-platform',
            Accept: 'application/vnd.github+json',
            Authorization: 'Bearer ' + TOKEN,
          },
          data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}
        ),
        timeout: 25000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch (e) {
            json = null;
          }
          resolve({ status: res.statusCode, json, text });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('github timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function managed(p) {
  if (SKIP.has(p)) return false;
  return DIRS.some((d) => p === d || p.startsWith(d + '/'));
}

function blobSha(buf) {
  return crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');
}

function walk(rel, out) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true });
  } catch (e) {
    return out;
  }
  for (const e of entries) {
    const p = rel + '/' + e.name;
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && managed(p)) out.push(p);
  }
  return out;
}

function localFiles() {
  const out = [];
  for (const d of DIRS) walk(d, out);
  return out;
}

async function tree() {
  const res = await request('GET', `/repos/${REPO}/git/trees/${BRANCH}?recursive=1`);
  if (res.status !== 200 || !res.json || !Array.isArray(res.json.tree)) {
    throw new Error('tree ' + res.status + ' ' + (res.text || '').slice(0, 160));
  }
  const map = new Map();
  for (const e of res.json.tree) {
    if (e.type === 'blob' && managed(e.path)) map.set(e.path, e.sha);
  }
  return map;
}

async function put(p, buf) {
  const body = {
    message: 'data: ' + p + ' (' + new Date().toISOString().slice(0, 19) + 'Z)',
    content: buf.toString('base64'),
    branch: BRANCH,
  };
  const known = remoteShas.get(p);
  if (known) body.sha = known;
  let res = await request('PUT', `/repos/${REPO}/contents/${encodeURI(p)}`, body);
  if (res.status === 409 || res.status === 422) {
    const cur = await request('GET', `/repos/${REPO}/contents/${encodeURI(p)}?ref=${BRANCH}`);
    if (cur.status === 200 && cur.json && cur.json.sha) {
      body.sha = cur.json.sha;
      res = await request('PUT', `/repos/${REPO}/contents/${encodeURI(p)}`, body);
    }
  }
  if (res.status >= 200 && res.status < 300 && res.json && res.json.content) {
    remoteShas.set(p, res.json.content.sha);
    return true;
  }
  console.error('[cloud] put failed', p, res.status, (res.text || '').slice(0, 160));
  return false;
}

async function del(p) {
  const sha = remoteShas.get(p);
  if (!sha) return false;
  const res = await request('DELETE', `/repos/${REPO}/contents/${encodeURI(p)}`, {
    message: 'data: remove ' + p,
    sha,
    branch: BRANCH,
  });
  if (res.status === 200) {
    remoteShas.delete(p);
    return true;
  }
  console.error('[cloud] delete failed', p, res.status);
  return false;
}

// Restore the repo's data over the image's snapshot. Remote wins.
async function pull() {
  if (!ON) return { ok: false, reason: 'GITHUB_TOKEN not set' };
  try {
    const remotes = await tree();
    remoteShas = new Map(remotes);
    let got = 0;
    for (const [p, sha] of remotes) {
      const abs = path.join(ROOT, p);
      let same = false;
      try {
        same = blobSha(fs.readFileSync(abs)) === sha;
      } catch (e) {
        same = false;
      }
      if (same) continue;
      const res = await request('GET', `/repos/${REPO}/git/blobs/${sha}`);
      if (res.status !== 200 || !res.json || !res.json.content) continue;
      const buf = Buffer.from(res.json.content, res.json.encoding === 'base64' ? 'base64' : 'utf8');
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, buf);
      got += 1;
    }
    console.log('[cloud] restored ' + got + ' file(s) from ' + REPO + '@' + BRANCH);
    return { ok: true, restored: got };
  } catch (e) {
    console.error('[cloud] pull failed:', e.message);
    return { ok: false, error: e.message };
  }
}

async function syncOnce() {
  if (!ON || running) {
    if (running) queued = true;
    return false;
  }
  running = true;
  let changed = 0;
  try {
    const remotes = await tree();
    remoteShas = new Map(remotes);
    const locals = localFiles();
    const seen = new Set();
    for (const p of locals) {
      seen.add(p);
      let buf;
      try {
        buf = fs.readFileSync(path.join(ROOT, p));
      } catch (e) {
        continue;
      }
      if (remotes.get(p) === blobSha(buf)) continue;
      if (await put(p, buf)) changed += 1;
    }
    for (const p of remotes.keys()) {
      if (seen.has(p)) continue;
      if (await del(p)) changed += 1;
    }
    if (changed) console.log('[cloud] synced ' + changed + ' change(s) to ' + REPO);
  } catch (e) {
    console.error('[cloud] sync failed:', e.message);
  } finally {
    running = false;
    if (queued) {
      queued = false;
      schedule(4000);
    }
  }
  return true;
}

function schedule(ms) {
  if (!ON) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    syncOnce();
  }, ms);
  if (timer.unref) timer.unref();
}

// Called after a write: get the change to GitHub quickly.
function touch() {
  if (!ON) return;
  schedule(1500);
}

function start() {
  if (!ON) {
    console.log('[cloud] off (no GITHUB_TOKEN) — data will reset on redeploy');
    return;
  }
  const every = Math.max(20, parseInt(process.env.CLOUD_SYNC_SECONDS || '45', 10) || 45);
  setInterval(() => syncOnce(), every * 1000).unref();
  console.log('[cloud] on — mirroring data/ and uploads/ to ' + REPO + '@' + BRANCH + ' every ' + every + 's');
}

module.exports = { enabled: ON, pull, syncOnce, touch, start, blobSha };
