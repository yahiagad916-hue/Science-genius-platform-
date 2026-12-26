'use strict';
// End-to-end test for student accounts and access codes.
//
// Runs the real server against a throwaway data directory, so it never touches
// the live collections. Start it with:  node test/e2e-students.js
//
// It covers: an empty store on first boot, signup validation, approval, sign-in,
// the temporary-password reset, blocking, claiming an account the teacher made,
// and codes that open one lesson or one course for a number of days.

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ADMIN_CODE = 'testcode-1234';
const APP_SECRET = 'test-secret-value-0123456789';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail) {
  if (cond) {
    passed += 1;
    console.log('  ✓ ' + name);
  } else {
    failed += 1;
    failures.push(name + (detail ? ' — ' + detail : ''));
    console.log('  ✗ ' + name + (detail ? ' — ' + detail : ''));
  }
}

function eq(name, actual, expected) {
  check(name, actual === expected, 'got ' + JSON.stringify(actual) + ', wanted ' + JSON.stringify(expected));
}

// ---------- a cookie jar ----------
function jar() {
  const store = new Map();
  return {
    header() {
      return Array.from(store.entries())
        .map(([k, v]) => k + '=' + v)
        .join('; ');
    },
    absorb(res) {
      const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const line of raw) {
        const [pair] = line.split(';');
        const i = pair.indexOf('=');
        const k = pair.slice(0, i).trim();
        const v = pair.slice(i + 1).trim();
        if (v === '' || /Max-Age=0/.test(line)) store.delete(k);
        else store.set(k, v);
      }
    },
    clear() {
      store.clear();
    },
  };
}

async function request(base, j, method, url, opts) {
  const o = opts || {};
  const headers = {};
  if (j && j.header()) headers.cookie = j.header();
  let body;
  if (o.form) {
    body = new URLSearchParams(o.form).toString();
    headers['content-type'] = 'application/x-www-form-urlencoded';
  }
  const res = await fetch(base + url, { method, headers, body, redirect: 'manual' });
  if (j) j.absorb(res);
  const text = await res.text();
  return { status: res.status, location: res.headers.get('location') || '', text, headers: res.headers };
}

// ---------- server control ----------
function startServer(port, dataDir) {
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      ADMIN_CODE,
      ADMIN_PATH: '/staffroom-9k4',
      APP_SECRET,
      NODE_ENV: 'test',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (d) => log.push(d.toString()));
  child.stderr.on('data', (d) => log.push(d.toString()));
  child.log = log;
  return child;
}

async function waitFor(port, tries) {
  for (let i = 0; i < (tries || 80); i++) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/health');
      if (res.ok) return true;
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

function stop(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch (e) {}
      resolve();
    }, 2500);
  });
}

function seedDir(withContent) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-data-'));
  if (withContent) {
    // real courses, lessons and exams so codes have something to open
    for (const f of ['site.json', 'courses.json', 'lessons.json', 'exams.json']) {
      fs.copyFileSync(path.join(ROOT, 'data', f), path.join(dir, f));
    }
  }
  // everything the app mutates starts empty
  for (const f of ['students.json', 'attempts.json', 'homework.json', 'orders.json', 'codes.json']) {
    fs.writeFileSync(path.join(dir, f), '[]', 'utf8');
  }
  return dir;
}

function readJson(dir, name) {
  return JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
}

// ---------- the run ----------
async function main() {
  // ===== 1. an empty store on first boot must not break anything =====
  console.log('\n1. First boot with an empty store');
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-empty-'));
  const portEmpty = 4401;
  let srv = startServer(portEmpty, emptyDir);
  let up = await waitFor(portEmpty);
  check('server boots with no data files at all', up);
  if (up) {
    const base = 'http://127.0.0.1:' + portEmpty;
    const home = await request(base, null, 'GET', '/');
    check('home page renders on an empty store', home.status === 200, 'status ' + home.status);
    const signup = await request(base, null, 'GET', '/signup');
    check('signup page renders on an empty store', signup.status === 200);
    const login = await request(base, null, 'GET', '/login');
    check('login page renders on an empty store', login.status === 200);
    const health = await request(base, null, 'GET', '/health');
    check('health is ok', health.status === 200);
  }
  await stop(srv);

  // ===== 2. the real flow, with content =====
  const dataDir = seedDir(true);
  const port = 4402;
  const base = 'http://127.0.0.1:' + port;
  srv = startServer(port, dataDir);
  up = await waitFor(port);
  if (!up) {
    console.log('server did not start:\n' + srv.log.join(''));
    process.exit(1);
  }

  const lessons = readJson(dataDir, 'lessons');
  const courses = readJson(dataDir, 'courses');
  const lessonA = lessons[0];
  const lessonB = lessons.find((l) => l.courseId === lessonA.courseId && l.id !== lessonA.id) || lessons[1];
  const courseA = courses.find((c) => c.id === lessonA.courseId) || courses[0];

  const student = jar();
  const NAME = 'أحمد محمد علي';
  const PHONE = '01099887766';
  const NID = '31005200102193'; // 2010-05-20, Cairo (01), male
  const PASSWORD = 'Sg!2026pass';

  // ---------- signup validation ----------
  console.log('\n2. Signup checks the details');
  const signupPage = await request(base, null, 'GET', '/signup');
  check('signup page asks for the national ID', signupPage.text.includes('الرقم القومي'));
  check('signup page asks for the phone', signupPage.text.includes('رقم الموبايل'));
  check('signup page asks for a password', signupPage.text.includes('الباسورد'));
  check('codes are not offered as a way in', !/دخول.{0,40}كود|الكود اللي المدرس بعتهولك/.test(signupPage.text));

  const base_form = { name: NAME, phone: PHONE, nationalId: NID, password: PASSWORD, confirm: PASSWORD };
  const cases = [
    ['a one-word name', { name: 'أحمد', phone: PHONE, nationalId: NID }, 'name'],
    ['a landline instead of a mobile', { name: NAME, phone: '0403334444', nationalId: NID }, 'phone'],
    ['a 13-digit national ID', { name: NAME, phone: PHONE, nationalId: '3100520170219' }, 'nidLength'],
    ['an impossible birth date in the ID', { name: NAME, phone: PHONE, nationalId: '31002391702193' }, 'nidFormat'],
    ['a 5-letter password', { name: NAME, phone: PHONE, nationalId: NID, password: 'abc12' }, 'weak'],
    ['a password that is only 123456', { name: NAME, phone: PHONE, nationalId: NID, password: '123456', confirm: '123456' }, 'trivial'],
    ['a password typed twice differently', { name: NAME, phone: PHONE, nationalId: NID, password: PASSWORD, confirm: 'other123' }, 'mismatch'],
  ];
  for (const [label, form, want] of cases) {
    const r = await request(base, null, 'POST', '/signup', { form: Object.assign({}, base_form, form) });
    check('rejects ' + label, r.status === 303 && r.location.includes('error=' + want), 'location ' + r.location);
  }

  // ---------- signup ----------
  console.log('\n3. A student makes his account');
  const made = await request(base, student, 'POST', '/signup', { form: base_form });
  check('signup redirects a new account to the waiting page', made.status === 303 && made.location === '/pending', made.location);
  check('signup sets a session cookie', student.header().includes('sg_student='));

  const rows = readJson(dataDir, 'students');
  const created = rows.find((s) => s.phone === PHONE);
  check('the account is stored', !!created);
  check('the password is stored hashed with scrypt', /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/.test(created.passwordHash || ''), created.passwordHash);
  check('the password is nowhere in clear', !JSON.stringify(created).includes(PASSWORD));
  check('the national ID is stored', created.nationalId === NID);
  check('the birth date is read out of the ID', created.birthDate === '2010-05-20', created.birthDate);
  check('the governorate is read out of the ID', created.governorate === 'القاهرة', created.governorate);
  check('a new signup starts unapproved', created.approved === false);

  const dupPhone = await request(base, null, 'POST', '/signup', { form: Object.assign({}, base_form, { nationalId: '31005201702194' }) });
  check('the same phone cannot sign up twice', dupPhone.location.includes('error=phoneTaken'), dupPhone.location);
  const dupNid = await request(base, null, 'POST', '/signup', { form: Object.assign({}, base_form, { phone: '01099887711' }) });
  check('the same national ID cannot sign up twice', dupNid.location.includes('error=nidTaken'), dupNid.location);

  // ---------- nothing until the teacher approves ----------
  console.log('\n4. An unapproved account sees nothing');
  const blockedHome = await request(base, student, 'GET', '/');
  check('home is held at the waiting page', blockedHome.status === 303 && blockedHome.location === '/pending', blockedHome.location);
  const pendingPage = await request(base, student, 'GET', '/pending');
  check('the waiting page explains what happens next', pendingPage.status === 200 && pendingPage.text.includes('المدرس'), 'status ' + pendingPage.status);
  const blockedLesson = await request(base, student, 'GET', '/lesson/' + lessonA.id);
  check('an unapproved account cannot open a lesson', blockedLesson.status === 303, 'status ' + blockedLesson.status);

  // ---------- sign in with the password ----------
  console.log('\n5. Signing in');
  const wrong = await request(base, jar(), 'POST', '/login', { form: { phone: PHONE, password: 'notmypassword' } });
  check('a wrong password is refused', wrong.location.includes('error=credentials'), wrong.location);
  const legacyCode = await request(base, jar(), 'POST', '/login', { form: { phone: PHONE, code: created.code || 'ABCD-1234' } });
  check('a code cannot sign anyone in any more', legacyCode.location.includes('error='), legacyCode.location);
  const right = await request(base, jar(), 'POST', '/login', { form: { phone: PHONE, password: PASSWORD } });
  check('phone and password sign in', right.status === 303 && right.location === '/pending', right.location);

  // ---------- the teacher ----------
  console.log('\n6. The teacher approves the account');
  const teacher = jar();
  const badTeacher = await request(base, teacher, 'POST', '/staffroom-9k4/login', { form: { code: 'nope' } });
  check('a wrong teacher code is refused', badTeacher.status === 200 && badTeacher.text.includes('الكود غلط'));
  const okTeacher = await request(base, teacher, 'POST', '/staffroom-9k4/login', { form: { code: ADMIN_CODE } });
  check('the teacher gets in', okTeacher.status === 303);

  const panel = await request(base, teacher, 'GET', '/staffroom-9k4?tab=students');
  check('the panel lists the signup as waiting', panel.text.includes('طلبات تسجيل جديدة'));
  check('the panel shows the full national ID to verify', panel.text.includes(NID));
  check('the panel shows the birth date from the ID', panel.text.includes('2010-05-20'));

  const approved = await request(base, teacher, 'POST', '/staffroom-9k4/student/' + created.id + '/approve');
  check('approving works', approved.status === 303);
  check('the account is approved in the store', readJson(dataDir, 'students').find((s) => s.id === created.id).approved === true);

  const homeNow = await request(base, student, 'GET', '/');
  check('the approved student reaches the home page', homeNow.status === 200, 'status ' + homeNow.status);
  check('with no courses open yet', homeNow.text.includes('مفيش كورسات مفتوحة') || homeNow.text.includes('كلّم المدرس'));
  const stillBlocked = await request(base, student, 'GET', '/lesson/' + lessonA.id);
  check('but still cannot open a lesson with no course', stillBlocked.status === 403, 'status ' + stillBlocked.status);

  // ---------- a code that opens one lesson ----------
  console.log('\n7. A code opens one lesson');
  const issueLesson = await request(base, teacher, 'POST', '/staffroom-9k4/student/' + created.id + '/codes', {
    form: { target: 'lesson:' + lessonA.id, days: '0', note: 'تعويض درس' },
  });
  check('the teacher issues a lesson code', issueLesson.status === 303);
  const codesAfter = readJson(dataDir, 'codes');
  check('the code is stored against that student', codesAfter.length === 1 && codesAfter[0].studentId === created.id);
  const lessonCode = codesAfter[0].code;
  check('the code has the XXXX-XXXX shape', /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(lessonCode), lessonCode);
  check('the code is live but not used yet', codesAfter[0].status === 'issued');

  const codePage = await request(base, student, 'GET', '/code');
  check('the student has a place to type a code', codePage.status === 200 && codePage.text.includes('عندك كود'));

  const other = jar();
  const otherPhone = '01055554444';
  const otherSignup = await request(base, other, 'POST', '/signup', {
    form: { name: 'منى سيد حسن', phone: otherPhone, nationalId: '31008121702199', password: 'Another1!', confirm: 'Another1!' },
  });
  check('a second student can sign up', otherSignup.status === 303);
  const otherRow = readJson(dataDir, 'students').find((s) => s.phone === otherPhone);
  await request(base, teacher, 'POST', '/staffroom-9k4/student/' + otherRow.id + '/approve');
  const stolen = await request(base, other, 'POST', '/code', { form: { code: lessonCode } });
  check("another student cannot use someone else's code", stolen.location.includes('error=notYours'), stolen.location);
  const stolenOpen = await request(base, other, 'GET', '/lesson/' + lessonA.id);
  check('and it did not open anything for him', stolenOpen.status === 403, 'status ' + stolenOpen.status);

  const redeemed = await request(base, student, 'POST', '/code', { form: { code: lessonCode } });
  check('the student redeems his code', redeemed.status === 303 && redeemed.location.includes('notice='), redeemed.location);
  const openLesson = await request(base, student, 'GET', '/lesson/' + lessonA.id);
  check('the lesson now opens', openLesson.status === 200, 'status ' + openLesson.status);
  if (lessonB) {
    const otherLesson = await request(base, student, 'GET', '/lesson/' + lessonB.id);
    check('a different lesson in the same course stays closed', otherLesson.status === 403, 'status ' + otherLesson.status);
  }
  const again = await request(base, student, 'POST', '/code', { form: { code: lessonCode } });
  check('the same code cannot be used twice', again.location.includes('error=used'), again.location);

  // ---------- a code that opens a course for a few days ----------
  console.log('\n8. A code opens a course for a set number of days');
  const issueCourse = await request(base, teacher, 'POST', '/staffroom-9k4/student/' + created.id + '/codes', {
    form: { target: 'course:' + courseA.id, days: '3', note: '' },
  });
  check('the teacher issues a course code', issueCourse.status === 303);
  const courseCode = readJson(dataDir, 'codes').find((c) => c.scope === 'course');
  check('the course code has a 3-day life', courseCode && courseCode.days === 3);
  const redeemedCourse = await request(base, student, 'POST', '/code', { form: { code: courseCode.code } });
  check('the student redeems the course code', redeemedCourse.location.includes('notice='), redeemedCourse.location);
  const openCourse = await request(base, student, 'GET', '/course/' + courseA.id);
  check('the course page opens', openCourse.status === 200, 'status ' + openCourse.status);
  if (lessonB) {
    const bNow = await request(base, student, 'GET', '/lesson/' + lessonB.id);
    check('the whole course is open while the grant runs', bNow.status === 200, 'status ' + bNow.status);
  }
  const storedGrant = readJson(dataDir, 'codes').find((c) => c.id === courseCode.id);
  check('the grant got an end date about 3 days out', !!storedGrant.expiresAt && new Date(storedGrant.expiresAt) > new Date(Date.now() + 2.5 * 864e5));

  // ---------- revoking ----------
  console.log('\n9. The teacher can revoke a code');
  const revoke = await request(base, teacher, 'POST', '/staffroom-9k4/code/' + storedGrant.id + '/revoke');
  check('revoking works', revoke.status === 303);
  if (lessonB) {
    const otherAfter = await request(base, student, 'GET', '/lesson/' + lessonB.id);
    check('the lesson that only the revoked course code opened is closed again', otherAfter.status === 403, 'status ' + otherAfter.status);
  }
  const lessonStillOpen = await request(base, student, 'GET', '/lesson/' + lessonA.id);
  check('the lesson opened by the other code is unaffected', lessonStillOpen.status === 200, 'status ' + lessonStillOpen.status);
  const courseAfter = await request(base, student, 'GET', '/course/' + courseA.id);
  check(
    'the course page shows him only the one lesson he still has',
    courseAfter.status === 200 && courseAfter.text.includes(lessonA.title) && (!lessonB || !courseAfter.text.includes(lessonB.title)),
    'status ' + courseAfter.status
  );

  // ---------- a forgotten password ----------
  console.log('\n10. A forgotten password, without email');
  const tempRes = await request(base, teacher, 'POST', '/staffroom-9k4/student/' + created.id + '/temp-password');
  check('the teacher can issue a temporary password', tempRes.status === 303);
  const shown = await request(base, teacher, 'GET', '/staffroom-9k4/student/' + created.id);
  const m = shown.text.match(/temp-pw-v"[^>]*>([A-Z2-9]{8})</);
  check('the temporary password is shown once to the teacher', !!m, m ? m[1] : 'not found');
  const tempPw = m ? m[1] : '';
  const shownAgain = await request(base, teacher, 'GET', '/staffroom-9k4/student/' + created.id);
  check('and not again on the next load', !shownAgain.text.match(/temp-pw-v"[^>]*>[A-Z2-9]{8}</));

  const oldPw = await request(base, jar(), 'POST', '/login', { form: { phone: PHONE, password: PASSWORD } });
  check('the old password stops working', oldPw.location.includes('error=credentials'), oldPw.location);
  const withTemp = jar();
  const tempLogin = await request(base, withTemp, 'POST', '/login', { form: { phone: PHONE, password: tempPw } });
  check('the temporary password works', tempLogin.status === 303 && tempLogin.location.startsWith('/set-password'), tempLogin.location);
  const forced = await request(base, withTemp, 'GET', '/lesson/' + lessonA.id);
  check('and cannot be used to browse around', forced.status === 303 && forced.location.startsWith('/set-password'), forced.location);
  const NEWPASS = 'Fresh-Pass-9';
  const setIt = await request(base, withTemp, 'POST', '/set-password', { form: { password: NEWPASS, confirm: NEWPASS, next: '/' } });
  check('the student picks a new password', setIt.status === 303);
  const afterNew = await request(base, jar(), 'POST', '/login', { form: { phone: PHONE, password: NEWPASS } });
  check('the new password signs in', afterNew.status === 303 && afterNew.location === '/', afterNew.location);
  const tempDead = await request(base, jar(), 'POST', '/login', { form: { phone: PHONE, password: tempPw } });
  check('the temporary password is dead', tempDead.location.includes('error=credentials'));

  // ---------- blocking ----------
  console.log('\n11. Blocking an account kills live sessions');
  const live = jar();
  await request(base, live, 'POST', '/login', { form: { phone: PHONE, password: NEWPASS } });
  const beforeBlock = await request(base, live, 'GET', '/');
  check('the session works before the block', beforeBlock.status === 200);
  await request(base, teacher, 'POST', '/staffroom-9k4/student/' + created.id + '/block');
  const afterBlock = await request(base, live, 'GET', '/lesson/' + lessonA.id);
  check('the same cookie stops working after the block', afterBlock.status === 303, 'status ' + afterBlock.status);
  const blockedLogin = await request(base, jar(), 'POST', '/login', { form: { phone: PHONE, password: NEWPASS } });
  check('and he cannot sign in', blockedLogin.location.includes('error=blocked'), blockedLogin.location);
  await request(base, teacher, 'POST', '/staffroom-9k4/student/' + created.id + '/block');

  // ---------- claiming an account the teacher made ----------
  console.log('\n12. A student claims the account the teacher made');
  const CLAIM_PHONE = '01033332222';
  const addForm = { name: 'سارة إبراهيم فؤاد', phone: CLAIM_PHONE, nationalId: '', courseIds: courseA.id };
  const added = await request(base, teacher, 'POST', '/staffroom-9k4/student', { form: addForm });
  check('the teacher can add a student by hand', added.status === 303, added.location);
  const preMade = readJson(dataDir, 'students').find((s) => s.phone === CLAIM_PHONE);
  check('that account has no password yet', !!preMade && !preMade.passwordHash);
  check('the teacher-made account counts as approved', preMade.approved === true);
  check('and already has the course', (preMade.courseIds || []).includes(courseA.id));

  const claimer = jar();
  const claimed = await request(base, claimer, 'POST', '/signup', {
    form: { name: 'سارة إبراهيم فؤاد', phone: CLAIM_PHONE, nationalId: '31011011702207', password: 'Sara-2026!', confirm: 'Sara-2026!' },
  });
  check('signing up with that phone claims it', claimed.status === 303 && claimed.location === '/', claimed.location);
  const claimedRow = readJson(dataDir, 'students').find((s) => s.phone === CLAIM_PHONE);
  check('the courses the teacher set are kept', (claimedRow.courseIds || []).includes(courseA.id));
  check('the claim did not create a second account', readJson(dataDir, 'students').filter((s) => s.phone === CLAIM_PHONE).length === 1);
  check('the claim keeps the approval', claimedRow.approved === true);
  const claimCourse = await request(base, claimer, 'GET', '/course/' + courseA.id);
  check('so the course is open immediately', claimCourse.status === 200, 'status ' + claimCourse.status);

  // ---------- the subscribe page starts closed ----------
  console.log('\n13. The subscribe page is closed until the teacher opens it');
  const offPage = await request(base, null, 'GET', '/subscribe');
  check(
    'a direct visit says the platform is not taking payments',
    offPage.status === 200 && offPage.text.includes('الاشتراك مقفول'),
    'status ' + offPage.status
  );
  check('and does not show the payment form', !offPage.text.includes('name="reference"'));
  const homeOff = await request(base, null, 'GET', '/');
  check('no subscribe link on the home page', !homeOff.text.includes('href="/subscribe"'));
  const ordersBefore = readJson(dataDir, 'orders').length;
  const sneaky = await request(base, null, 'POST', '/subscribe', {
    form: { name: 'كريم أشرف محمود', phone: '01077776666', courseId: courseA.id, method: 'vodafone', reference: '1234' },
  });
  check(
    'posting the form directly creates nothing',
    sneaky.location === '/subscribe' && readJson(dataDir, 'orders').length === ordersBefore,
    sneaky.location
  );

  const settingsForm = (extra) =>
    Object.assign(
      {
        brandName: 'ساينس جينيس',
        brandHeadline: 'شرح مختلف',
        brandTagline: 'منصة',
        teacherName: 'المدرس',
        payVodafone: '01000000000',
        payInstapay: '',
        payNote: '',
        contactPhone: '',
      },
      extra || {}
    );
  const opened = await request(base, teacher, 'POST', '/staffroom-9k4/settings', {
    form: settingsForm({ payPublic: '1' }),
  });
  check('the teacher can turn it on from settings', opened.status === 303);
  const onPage = await request(base, null, 'GET', '/subscribe');
  check('the form comes back', onPage.status === 200 && onPage.text.includes('name="reference"'));
  const homeOn = await request(base, null, 'GET', '/');
  check('and the footer link with it', homeOn.text.includes('href="/subscribe"'));

  // ---------- a payment order still gates a course ----------
  console.log('\n14. A confirmed payment opens a course on an existing account');
  const PAY_PHONE = '01077776666';
  const payer = jar();
  await request(base, payer, 'POST', '/signup', {
    form: { name: 'كريم أشرف محمود', phone: PAY_PHONE, nationalId: '31012251702215', password: 'Karim-2026!', confirm: 'Karim-2026!' },
  });
  const paidRow = readJson(dataDir, 'students').find((s) => s.phone === PAY_PHONE);
  check('he starts with no courses', (paidRow.courseIds || []).length === 0);
  const order = await request(base, null, 'POST', '/subscribe', {
    form: { name: 'كريم أشرف محمود', phone: PAY_PHONE, courseId: courseA.id, method: 'vodafone', reference: '99887766' },
  });
  check('a payment order can be sent', order.status === 303 && order.location.startsWith('/subscribe/order/'), order.location);
  const orderId = order.location.split('/').pop();
  const confirmed = await request(base, teacher, 'POST', '/staffroom-9k4/order/' + orderId + '/confirm');
  check('the teacher confirms it', confirmed.status === 303);
  const paidAfter = readJson(dataDir, 'students').find((s) => s.phone === PAY_PHONE);
  check('the course lands on the account he signed up with', (paidAfter.courseIds || []).includes(courseA.id));
  check('and the payment approves the account', paidAfter.approved === true);
  check('no code was handed out', readJson(dataDir, 'orders').find((o) => o.id === orderId).code === '');

  // ---------- the backup still works ----------
  console.log('\n15. The export still works');
  const zip = await fetch(base + '/staffroom-9k4/export', { headers: { cookie: teacher.header() } });
  const buf = Buffer.from(await zip.arrayBuffer());
  check('the backup downloads', zip.status === 200 && buf.length > 100, 'status ' + zip.status);
  check('it is a real zip', buf.slice(0, 2).toString() === 'PK');
  check('it carries the students file', buf.includes(Buffer.from('students.json')));
  check('it carries the new codes file', buf.includes(Buffer.from('codes.json')));

  // ---------- and it can be closed again ----------
  console.log('\n15b. Turning it back off closes it again');
  await request(base, teacher, 'POST', '/staffroom-9k4/settings', { form: settingsForm({}) });
  const offAgain = await request(base, null, 'GET', '/subscribe');
  check('the page is closed again', offAgain.text.includes('الاشتراك مقفول'));
  check('the orders the teacher already has are untouched', readJson(dataDir, 'orders').length > 0);

  // ---------- sessions survive a restart ----------
  console.log('\n16. A restart does not sign anyone out');
  const beforeRestart = await request(base, claimer, 'GET', '/course/' + courseA.id);
  check('the session works before the restart', beforeRestart.status === 200);
  await stop(srv);
  srv = startServer(port, dataDir);
  up = await waitFor(port);
  check('the server came back up', up);
  const afterRestart = await request(base, claimer, 'GET', '/course/' + courseA.id);
  check('the same cookie still works after a restart', afterRestart.status === 200, 'status ' + afterRestart.status);
  const dataAfter = await request(base, jar(), 'POST', '/login', { form: { phone: CLAIM_PHONE, password: 'Sara-2026!' } });
  check('and the account survived with its password', dataAfter.status === 303 && dataAfter.location === '/', dataAfter.location);

  await stop(srv);

  console.log('\n' + '-'.repeat(52));
  console.log(passed + ' passed, ' + failed + ' failed');
  if (failed) {
    console.log('\nFailures:');
    for (const f of failures) console.log('  - ' + f);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
