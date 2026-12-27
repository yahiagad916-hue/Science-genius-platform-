'use strict';
// HTTP helpers: responses, bodies, multipart, cookies, static files, video links.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aac': 'audio/aac',
  '.webm': 'video/webm',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function mimeFor(p) {
  return MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
}

function send(res, status, body, headers) {
  const h = Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, headers || {});
  res.writeHead(status, h);
  res.end(body);
}

function html(res, body, status) {
  send(res, status || 200, body, { 'Content-Type': 'text/html; charset=utf-8' });
}

function json(res, obj, status) {
  send(res, status || 200, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });
}

function redirect(res, location, headers) {
  send(res, 303, '', Object.assign({ Location: location }, headers || {}));
}

function notFound(res, body) {
  html(res, body || '<h1>404</h1>', 404);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('body too large'), { code: 'TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseForm(buf) {
  const out = {};
  const s = buf.toString('utf8');
  new URLSearchParams(s).forEach((v, k) => {
    if (Object.prototype.hasOwnProperty.call(out, k)) {
      out[k] = Array.isArray(out[k]) ? out[k].concat([v]) : [out[k], v];
    } else {
      out[k] = v;
    }
  });
  return out;
}

function headerParam(header, key) {
  const re = new RegExp(key + '="([^"]*)"', 'i');
  const m = header.match(re);
  return m ? m[1] : '';
}

// Minimal but correct multipart/form-data parser.
function parseMultipart(buf, boundary) {
  const fields = {};
  const files = {};
  const delim = Buffer.from('--' + boundary);
  let pos = buf.indexOf(delim);
  if (pos === -1) return { fields, files };
  while (pos !== -1) {
    const after = pos + delim.length;
    if (buf.slice(after, after + 2).toString() === '--') break;
    let start = after;
    if (buf[start] === 13 && buf[start + 1] === 10) start += 2;
    const next = buf.indexOf(delim, start);
    if (next === -1) break;
    let end = next;
    if (buf[end - 2] === 13 && buf[end - 1] === 10) end -= 2;
    const part = buf.slice(start, end);
    const sep = part.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const rawHeaders = part.slice(0, sep).toString('utf8');
      const data = part.slice(sep + 4);
      const name = headerParam(rawHeaders, 'name');
      const filename = headerParam(rawHeaders, 'filename');
      const ctype = (rawHeaders.match(/content-type:\s*([^\r\n]+)/i) || [])[1] || '';
      if (name) {
        if (filename) {
          files[name] = { filename, contentType: ctype.trim(), data };
        } else {
          fields[name] = data.toString('utf8');
        }
      }
    }
    pos = next;
  }
  return { fields, files };
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((pair) => {
    const i = pair.indexOf('=');
    if (i > -1) out[pair.slice(0, i).trim()] = decodeURIComponent(pair.slice(i + 1).trim());
  });
  return out;
}

function serveFile(res, filePath, opts) {
  const o = opts || {};
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) throw new Error('not a file');
  } catch (e) {
    return notFound(res, '<h1>الملف مش موجود</h1>');
  }
  const headers = {
    'Content-Type': mimeFor(filePath),
    'Content-Length': stat.size,
    'Cache-Control': o.cache || 'public, max-age=60',
  };
  if (o.download) {
    headers['Content-Disposition'] =
      "attachment; filename*=UTF-8''" + encodeURIComponent(o.download);
  }
  if (o.inline) {
    headers['Content-Disposition'] =
      "inline; filename*=UTF-8''" + encodeURIComponent(o.inline);
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

// Turn a pasted video link into something the lesson page can render.
function parseVideo(input) {
  const url = String(input || '').trim();
  if (!url) return { type: 'none' };
  const yt = url.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/
  );
  if (yt) return { type: 'youtube', url, embedId: yt[1] };
  if (/^https?:\/\//i.test(url)) {
    if (/\.(mp4|webm|ogg|mov|m4v)(\?|$)/i.test(url)) return { type: 'file', url, src: url };
    return { type: 'link', url };
  }
  return { type: 'none' };
}

function safeName(name) {
  const base = path.basename(String(name || 'file'))
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  return base || 'file';
}


// ---------- admin base path ----------
// The teacher panel is served from a path that nothing in the UI links to, so a
// student never sees a way in. Change it with the ADMIN_PATH env var on the host.
function adminBase() {
  const raw = String(process.env.ADMIN_PATH || '/staffroom-9k4').trim();
  const p = ('/' + raw.replace(/^\/+/, '')).replace(/\/+$/, '');
  return p === '' ? '/staffroom-9k4' : p;
}

// ---------- zip (store, no compression) ----------
// Enough to hand a backup back as a real .zip without any dependency.
let CRC_TABLE = null;
function crcTable() {
  if (CRC_TABLE) return CRC_TABLE;
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  CRC_TABLE = t;
  return t;
}

function crc32(buf) {
  const t = crcTable();
  let c = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ t[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function zipStore(entries) {
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(String(e.name), 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, name]));
    offset += local.length + name.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([].concat(chunks, [cdBuf, end]));
}

function hmac(secret, value) {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

module.exports = {
  adminBase,
  zipStore,
  crc32,
  MIME,
  mimeFor,
  send,
  html,
  json,
  redirect,
  notFound,
  readBody,
  parseForm,
  parseMultipart,
  parseCookies,
  serveFile,
  parseVideo,
  safeName,
  hmac,
};
