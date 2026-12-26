'use strict';
// Student accounts: identity, password sign-in, and targeted access grants.
//
// How it works now:
//   - An account is the way in. The student makes it once (full name, phone,
//     national ID, password) or the teacher makes it, and from then on the
//     student signs in with phone + password.
//   - The teacher verifies who the student is (name, phone, national ID) and
//     approves the account, then opens courses for it. A confirmed payment is
//     still what opens a course.
//   - A code is NOT a way to sign in. It is a grant the teacher issues to one
//     student: it opens a single lesson, or one course for a number of days.
//     The teacher can see every code and revoke it.
const crypto = require('crypto');
const store = require('./store');
const lib = require('./lib');

const COOKIE = 'sg_student';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days, survives closing the browser
const MIN_PASSWORD = 6;
const MAX_FAILS = 8;
const LOCK_MS = 10 * 60 * 1000;

// Egyptian national ID: C YYMMDD GG SSSS K
//   C = century (2 = 1900s, 3 = 2000s), GG = governorate, the 13th digit is
//   odd for males and even for females. We read the birth date and governorate
//   out of it so the teacher can check them against the student in front of him.
const GOV = {
  '01': 'القاهرة', '02': 'الإسكندرية', '03': 'بورسعيد', '04': 'السويس',
  '11': 'دمياط', '12': 'الدقهلية', '13': 'الشرقية', '14': 'القليوبية',
  '15': 'كفر الشيخ', '16': 'الغربية', '17': 'المنوفية', '18': 'البحيرة',
  '19': 'الإسماعيلية', '21': 'الجيزة', '22': 'بني سويف', '23': 'الفيوم',
  '24': 'المنيا', '25': 'أسيوط', '26': 'سوهاج', '27': 'قنا', '28': 'أسوان',
  '29': 'الأقصر', '31': 'البحر الأحمر', '32': 'الوادي الجديد', '33': 'مطروح',
  '34': 'شمال سيناء', '35': 'جنوب سيناء',
};

// ---------- normalising ----------
function normPhone(input) {
  let s = String(input || '').replace(/[^\d+]/g, '');
  if (s.startsWith('+20')) s = '0' + s.slice(3);
  else if (s.startsWith('0020')) s = '0' + s.slice(4);
  else if (s.startsWith('20') && s.length === 12) s = '0' + s.slice(2);
  return s;
}

function validPhone(phone) {
  return /^01[0125]\d{8}$/.test(String(phone || ''));
}

function normCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function prettyCode(code) {
  const c = normCode(code);
  return c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c;
}

function normNid(input) {
  return String(input || '').replace(/\D/g, '');
}

function maskNid(nid) {
  const s = normNid(nid);
  if (s.length !== 14) return s ? s.slice(0, 2) + '••••' : '';
  return s.slice(0, 2) + '••••••••••' + s.slice(-2);
}

// Returns { nid, birthDate, age, governorate, gender } or { error }.
function parseNid(input) {
  const s = normNid(input);
  if (s.length !== 14) return { error: 'nidLength' };
  const c = s[0];
  if (c !== '2' && c !== '3') return { error: 'nidFormat' };
  const year = (c === '2' ? 1900 : 2000) + Number(s.slice(1, 3));
  const month = Number(s.slice(3, 5));
  const day = Number(s.slice(5, 7));
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return { error: 'nidFormat' };
  }
  const now = new Date();
  if (d.getTime() > now.getTime()) return { error: 'nidFormat' };
  let age = now.getUTCFullYear() - year;
  const hadBirthday =
    now.getUTCMonth() + 1 > month || (now.getUTCMonth() + 1 === month && now.getUTCDate() >= day);
  if (!hadBirthday) age -= 1;
  if (age < 6 || age > 100) return { error: 'nidFormat' };
  const gov = s.slice(7, 9);
  return {
    nid: s,
    birthDate:
      String(year) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0'),
    age,
    governorate: GOV[gov] || '',
    govCode: gov,
    gender: Number(s[12]) % 2 === 1 ? 'male' : 'female',
  };
}

// ---------- codes and temp passwords ----------
function genCode() {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return prettyCode(out);
}

function uniqueCode() {
  for (let i = 0; i < 50; i++) {
    const c = genCode();
    if (!store.listCodes().some((g) => normCode(g.code) === normCode(c))) return c;
  }
  return prettyCode(crypto.randomBytes(6).toString('hex').slice(0, 8).toUpperCase());
}

// A temporary password the teacher hands over in person or on WhatsApp. The
// student must replace it the moment he signs in.
function generateTempPassword() {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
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

// Keeps the timing of a wrong phone number close to a wrong password, so the
// form cannot be used to find out which numbers have accounts.
function burnPasswordCheck(pw) {
  try {
    crypto.scryptSync(String(pw || 'x'), 'sg-dummy-salt', 32);
  } catch (e) {}
  return false;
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

// Passwords a class full of students would guess in a minute.
function trivialPassword(pw, phone, nid) {
  const p = String(pw || '');
  if (!p) return false;
  if (/^(.)\1+$/.test(p)) return true;
  if (phone && p === String(phone)) return true;
  if (nid && p === normNid(nid)) return true;
  if (/^(0123456789|1234567890|12345678|123456789|123456|654321|112233|123123)$/.test(p)) return true;
  return false;
}

function setPassword(student, pw) {
  const bad = passwordProblem(pw);
  if (bad) return { error: bad };
  const saved = store.saveStudent(
    Object.assign({}, student, {
      passwordHash: hashPassword(pw),
      passwordSetAt: store.nowISO(),
      forcePassword: false,
      sessionEpoch: (student.sessionEpoch || 0) + 1,
    })
  );
  return { student: saved };
}

// Teacher reset without email: a fresh temporary password to hand over. Every
// session the student had is dropped, and he must pick a new password.
function setTempPassword(student) {
  const pw = generateTempPassword();
  const saved = store.saveStudent(
    Object.assign({}, student, {
      passwordHash: hashPassword(pw),
      passwordSetAt: null,
      tempPasswordAt: store.nowISO(),
      forcePassword: true,
      sessionEpoch: (student.sessionEpoch || 0) + 1,
    })
  );
  return { student: saved, password: pw };
}

// Keeps the current password working until the student signs in, then forces a
// change. Live sessions are dropped now.
function forceNewPassword(student) {
  return store.saveStudent(
    Object.assign({}, student, {
      forcePassword: true,
      sessionEpoch: (student.sessionEpoch || 0) + 1,
    })
  );
}

// ---------- approval ----------
// Records the teacher made himself (by hand, or by confirming a payment) count
// as verified. Only a self-signup starts out unapproved.
function isApproved(student) {
  return !!(student && student.approved !== false);
}

function approve(student) {
  return store.saveStudent(
    Object.assign({}, student, {
      approved: true,
      approvedAt: store.nowISO(),
    })
  );
}

// ---------- sessions ----------
function epochOf(student) {
  return String((student && student.sessionEpoch) || 0);
}

function tokenFor(student) {
  return student.id + '.' + lib.hmac(store.sessionSecret(), 'student:' + student.id + ':' + epochOf(student));
}

function cookieFor(student, secure) {
  return (
    COOKIE +
    '=' +
    tokenFor(student) +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    MAX_AGE +
    (secure ? '; Secure' : '')
  );
}

function clearCookie() {
  return COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

// Returns the signed-in student, or null. Re-checks the live record every time,
// so a reset, a forced password change or a block invalidates sessions at once.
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

// ---------- throttling (in memory, resets on restart) ----------
const fails = new Map();

function throttleKey(phone, ip) {
  return 'p:' + String(phone || '') + '|ip:' + String(ip || '');
}

function isThrottled(phone, ip) {
  const rec = fails.get(throttleKey(phone, ip));
  if (!rec) return false;
  if (Date.now() > rec.until) {
    fails.delete(throttleKey(phone, ip));
    return false;
  }
  return rec.count >= MAX_FAILS;
}

function noteFail(phone, ip) {
  const k = throttleKey(phone, ip);
  const rec = fails.get(k) || { count: 0, until: 0 };
  rec.count += 1;
  rec.until = Date.now() + LOCK_MS;
  fails.set(k, rec);
  if (fails.size > 5000) fails.clear();
}

function clearFails(phone, ip) {
  fails.delete(throttleKey(phone, ip));
}

// ---------- sign up ----------
// One account per phone. If the teacher already made a record with this phone
// (a confirmed payment, or a student added by hand) and it has no password yet,
// the signup claims that record and keeps its courses, so nothing he set up is
// lost. A record the teacher made counts as verified, so it needs no second
// approval; a brand new one waits for the teacher.
function signUp(input) {
  const name = String(input.name || '').trim().replace(/\s+/g, ' ');
  const phone = normPhone(input.phone);
  const password = String(input.password || '');
  const confirm = input.confirm === undefined ? password : String(input.confirm);
  const noNid = !!input.noNid;

  if (name.length < 5 || name.split(' ').length < 2) return { error: 'name' };
  if (!validPhone(phone)) return { error: 'phone' };
  const bad = passwordProblem(password, confirm);
  if (bad) return { error: bad };
  if (trivialPassword(password, phone, input.nationalId)) return { error: 'trivial' };

  let nid = null;
  let nidInfo = null;
  if (!noNid) {
    const parsed = parseNid(input.nationalId);
    if (parsed.error) return { error: parsed.error };
    nid = parsed.nid;
    nidInfo = parsed;
    const other = store.listStudents().find((s) => normNid(s.nationalId) === nid);
    if (other) return { error: 'nidTaken' };
  }

  const samePhone = store.findStudentByPhone(phone);
  if (samePhone.length) {
    const existing = samePhone[0];
    if (existing.passwordHash) return { error: 'phoneTaken' };
    if (existing.nationalId && nid && normNid(existing.nationalId) !== nid) {
      return { error: 'nidMismatch' };
    }
    const claimed = store.saveStudent(
      Object.assign({}, existing, {
        name: name || existing.name,
        nationalId: nid || existing.nationalId || null,
        nationalIdMissing: !(nid || existing.nationalId),
        birthDate: nidInfo ? nidInfo.birthDate : existing.birthDate || null,
        governorate: nidInfo ? nidInfo.governorate : existing.governorate || '',
        gender: nidInfo ? nidInfo.gender : existing.gender || '',
        passwordHash: hashPassword(password),
        passwordSetAt: store.nowISO(),
        forcePassword: false,
        sessionEpoch: (existing.sessionEpoch || 0) + 1,
        signupAt: store.nowISO(),
        claimedAt: store.nowISO(),
        lastSignInAt: store.nowISO(),
      })
    );
    return { student: claimed, claimed: true };
  }

  const student = store.saveStudent({
    id: store.id('st'),
    name,
    phone,
    nationalId: nid,
    nationalIdMissing: !nid,
    birthDate: nidInfo ? nidInfo.birthDate : null,
    governorate: nidInfo ? nidInfo.governorate : '',
    gender: nidInfo ? nidInfo.gender : '',
    passwordHash: hashPassword(password),
    passwordSetAt: store.nowISO(),
    forcePassword: false,
    sessionEpoch: 1,
    active: true,
    approved: false,
    courseIds: [],
    createdAt: store.nowISO(),
    signupAt: store.nowISO(),
    lastSignInAt: store.nowISO(),
  });
  return { student, created: true };
}

// ---------- sign in ----------
// Phone + password, nothing else. A code never signs anyone in.
function signIn(phone, password, ip) {
  const p = normPhone(phone);
  const pw = String(password || '');
  if (!p || !pw) return { error: 'phone' };
  if (isThrottled(p, ip)) return { error: 'throttled' };

  const candidates = store.findStudentByPhone(p);
  if (!candidates.length) {
    burnPasswordCheck(pw);
    noteFail(p, ip);
    return { error: 'credentials' };
  }
  let match = null;
  for (const c of candidates) {
    if (c.passwordHash && verifyPassword(c, pw)) match = c;
  }
  if (!match) {
    noteFail(p, ip);
    return { error: 'credentials' };
  }
  if (!match.active) return { error: 'blocked' };
  clearFails(p, ip);
  const saved = store.saveStudent(
    Object.assign({}, match, { lastSignInAt: store.nowISO() })
  );
  return { student: saved };
}

// ---------- access ----------
// Two ways to reach a course: the teacher opened it on the account (after a
// payment, or by hand), or a code the teacher issued is still running.
function isGrantActive(g) {
  if (!g || g.status !== 'redeemed' || g.revokedAt) return false;
  if (!g.expiresAt) return true;
  return new Date(g.expiresAt).getTime() > Date.now();
}

function activeGrants(studentId) {
  return store.listCodes().filter((g) => g.studentId === studentId && isGrantActive(g));
}

function canAccess(student, courseId) {
  if (!student || !student.active || !isApproved(student)) return false;
  if (Array.isArray(student.courseIds) && student.courseIds.indexOf(courseId) !== -1) return true;
  return activeGrants(student.id).some((g) => g.scope === 'course' && g.targetId === courseId);
}

function canOpenLesson(student, lesson) {
  if (!lesson) return false;
  if (canAccess(student, lesson.courseId)) return true;
  if (!student || !student.active || !isApproved(student)) return false;
  return activeGrants(student.id).some((g) => g.scope === 'lesson' && g.targetId === lesson.id);
}

function canOpenCourse(student, courseId) {
  if (canAccess(student, courseId)) return true;
  if (!student || !student.active || !isApproved(student)) return false;
  const lessonIds = store.lessonsOfCourse(courseId).map((l) => l.id);
  if (!lessonIds.length) return false;
  return activeGrants(student.id).some(
    (g) => g.scope === 'lesson' && lessonIds.indexOf(g.targetId) !== -1
  );
}

// ---------- codes as grants ----------
function codeStatus(g) {
  if (!g) return 'missing';
  if (g.status === 'revoked' || g.revokedAt) return 'revoked';
  if (g.status !== 'redeemed') return 'issued';
  if (g.expiresAt && new Date(g.expiresAt).getTime() <= Date.now()) return 'expired';
  return 'active';
}

function grantTargetLabel(g) {
  if (!g) return '';
  if (g.scope === 'lesson') {
    const l = store.getLesson(g.targetId);
    return l ? 'درس: ' + l.title : 'درس محذوف';
  }
  const c = store.getCourse(g.targetId);
  return c ? 'كورس: ' + c.title : 'كورس محذوف';
}

function issueCode({ studentId, scope, targetId, days, note }) {
  const student = store.getStudent(studentId);
  if (!student) return { error: 'student' };
  if (scope !== 'lesson' && scope !== 'course') return { error: 'scope' };
  const target =
    scope === 'lesson' ? store.getLesson(targetId) : store.getCourse(targetId);
  if (!target) return { error: 'target' };
  const n = Math.max(0, Math.min(365, Number(days) || 0));
  const grant = store.addCode({
    id: store.id('cd'),
    code: uniqueCode(),
    studentId: student.id,
    studentName: student.name,
    phone: student.phone,
    scope,
    targetId: target.id,
    targetLabel: grantTargetLabel({ scope, targetId: target.id }),
    days: n,
    note: String(note || '').trim().slice(0, 200),
    status: 'issued',
    createdAt: store.nowISO(),
    redeemedAt: null,
    expiresAt: null,
    revokedAt: null,
  });
  return { grant };
}

// The student enters the code he was given. It only works for the account it
// was issued to.
function redeemCode(student, raw) {
  const value = normCode(raw);
  if (!value) return { error: 'code' };
  const g = store.listCodes().find((c) => normCode(c.code) === value);
  if (!g) return { error: 'code' };
  if (g.studentId !== student.id) return { error: 'notYours' };
  const status = codeStatus(g);
  if (status === 'revoked') return { error: 'revoked' };
  if (status === 'redeemed' || status === 'active' || status === 'expired') {
    return { error: status === 'expired' ? 'expired' : 'used' };
  }
  const days = Number(g.days) || 0;
  const saved = store.updateCode(g.id, {
    status: 'redeemed',
    redeemedAt: store.nowISO(),
    expiresAt: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null,
  });
  return { grant: saved };
}

function revokeCode(id) {
  const g = store.getCode(id);
  if (!g) return { error: 'missing' };
  return {
    grant: store.updateCode(g.id, { status: 'revoked', revokedAt: store.nowISO() }),
  };
}

function nameOf(student) {
  return (student && student.name ? student.name : '').trim();
}

module.exports = {
  COOKIE,
  MIN_PASSWORD,
  GOV,
  normPhone,
  validPhone,
  normCode,
  prettyCode,
  normNid,
  maskNid,
  parseNid,
  genCode,
  uniqueCode,
  generateTempPassword,
  hashPassword,
  verifyPassword,
  hasPassword,
  mustSetPassword,
  passwordProblem,
  trivialPassword,
  setPassword,
  setTempPassword,
  forceNewPassword,
  isApproved,
  approve,
  tokenFor,
  cookieFor,
  clearCookie,
  current,
  signUp,
  signIn,
  canAccess,
  canOpenLesson,
  canOpenCourse,
  isGrantActive,
  activeGrants,
  codeStatus,
  grantTargetLabel,
  issueCode,
  redeemCode,
  revokeCode,
  nameOf,
};
