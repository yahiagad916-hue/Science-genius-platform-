'use strict';
// Student accounts: phone + personal code for the first sign-in, then a password.
// Cookie session, per-course access, block/reset kills live sessions immediately.
const crypto = require('crypto');
const store = require('./store');
const lib = require('./lib');

const COOKIE = 'sg_student';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days, survives closing the browser
const MIN_PASSWORD = 6;

function normPhone(input) {
  let s = String(input || '').replace(/[^\d+]/g, '');
  if (s.startsWith('+20')) s = '0' + s.slice(3);
  else if (s.startsWith('0020')) s = '0' + s.slice(4);
  else if (s.startsWith('20') && s.length === 12) s = '0' + s.slice(2);
  return s;
}

function normCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function prettyCode(code) {
  const c = normCode(code);
  return c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c;
}

function genCode() {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return prettyCode(out);
}

function uniqueCode() {
  for (let i = 0; i < 50; i++) {
    const c = genCode();
    if (!store.findStudentByCode(c)) return c;
  }
  return prettyCode(crypto.randomBytes(6).toString('hex').slice(0, 8).toUpperCase());
}

// ---------- passwords ----------
// scrypt with a random salt per student. Never stored or logged in clear.
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return 'scrypt$' + salt + '$' + hash;
}

function verifyPassword(student, pw) {
  if (!student || !student.passwordHash) return false;
  const parts = String(student.passwordHash).split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  let hash;
  try {
    hash = crypto.scryptSync(String(pw), parts[1], 32);
  } catch (e) {
    return false;
  }
  let want;
  try {
    want = Buffer.from(parts[2], 'hex');
  } catch (e) {
    return false;
  }
  if (want.length !== hash.length) return false;
  return crypto.timingSafeEqual(hash, want);
}

function hasPassword(student) {
  return !!(student && student.passwordHash);
}

function mustSetPassword(student) {
  return !!(student && (!student.passwordHash || student.forcePassword));
}

function passwordProblem(pw, confirm) {
  const p = String(pw || '');
  if (p.length < MIN_PASSWORD) return 'weak';
  if (confirm !== undefined && p !== String(confirm || '')) return 'mismatch';
  return null;
}

function setPassword(student, pw) {
  const bad = passwordProblem(pw);
  if (bad) return { error: bad };
  const saved = store.saveStudent(
    Object.assign({}, student, {
      passwordHash: hashPassword(pw),
      passwordSetAt: store.nowISO(),
      forcePassword: false,
      sessionEpoch: ((student.sessionEpoch || 0) + 1),
    })
  );
  return { student: saved };
}

// Teacher reset: forget the password and hand out a fresh code, so the student
// signs in with the code once and picks a new password.
function resetPassword(student) {
  return store.saveStudent(
    Object.assign({}, student, {
      passwordHash: null,
      passwordSetAt: null,
      forcePassword: false,
      code: uniqueCode(),
      sessionEpoch: ((student.sessionEpoch || 0) + 1),
    })
  );
}

// Teacher asks for a new password: keeps the current one working until the
// student signs in, then forces a change. Live sessions are dropped.
function forceNewPassword(student) {
  return store.saveStudent(
    Object.assign({}, student, {
      forcePassword: true,
      sessionEpoch: ((student.sessionEpoch || 0) + 1),
    })
  );
}

// ---------- sessions ----------
function epochOf(student) {
  return String((student && student.sessionEpoch) || 0);
}

function tokenFor(student) {
  return (
    student.id +
    '.' +
    lib.hmac(store.adminSecret(), 'student:' + student.id + ':' + normCode(student.code) + ':' + epochOf(student))
  );
}

function cookieFor(student) {
  return COOKIE + '=' + tokenFor(student) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + MAX_AGE;
}

function clearCookie() {
  return COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

// Returns the signed-in student, or null. Re-checks the live record every time,
// so a reset, a forced password change or a block invalidates sessions immediately.
function current(req) {
  const raw = lib.parseCookies(req)[COOKIE];
  if (!raw || raw.indexOf('.') === -1) return null;
  const id = raw.slice(0, raw.indexOf('.'));
  const student = store.getStudent(id);
  if (!student || !student.active) return null;
  const expected = tokenFor(student);
  if (raw.length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < raw.length; i++) diff |= raw.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0 ? student : null;
}

// Sign-in accepts either the password (normal case) or the code (first time, or
// right after the teacher resets it). A student who has a password must use it.
function signIn(phone, secret) {
  const p = normPhone(phone);
  const s = String(secret || '').trim();
  if (!p || !s) return { error: 'phone' };
  const candidates = store.findStudentByPhone(p);
  if (!candidates.length) return { error: 'credentials' };
  let byPassword = null;
  let byCode = null;
  for (const c of candidates) {
    if (c.passwordHash && verifyPassword(c, s)) byPassword = c;
    else if (normCode(c.code) === normCode(s)) byCode = c;
  }
  const match = byPassword || byCode;
  if (!match) return { error: 'credentials' };
  if (!match.active) return { error: 'blocked' };
  if (!byPassword && byCode && byCode.passwordHash) return { error: 'usePassword' };
  const saved = store.saveStudent(Object.assign({}, match, { lastSignInAt: store.nowISO() }));
  return { student: saved, byPassword: !!byPassword };
}

function canAccess(student, courseId) {
  if (!student) return false;
  return Array.isArray(student.courseIds) && student.courseIds.indexOf(courseId) !== -1;
}

function nameOf(student) {
  return (student && student.name ? student.name : '').trim();
}

module.exports = {
  COOKIE,
  MIN_PASSWORD,
  normPhone,
  normCode,
  prettyCode,
  genCode,
  uniqueCode,
  hashPassword,
  verifyPassword,
  hasPassword,
  mustSetPassword,
  passwordProblem,
  setPassword,
  resetPassword,
  forceNewPassword,
  tokenFor,
  cookieFor,
  clearCookie,
  current,
  signIn,
  canAccess,
  nameOf,
};
