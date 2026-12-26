'use strict';
// Science Genius teaching platform — plain Node server, no dependencies.
const http = require('http');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const lib = require('./lib');
const views = require('./views');
const lessonViews = require('./views-lesson');
const studentViews = require('./views-student');
const studentAuth = require('./student-auth');
const adminRoutes = require('./routes-admin');
const payments = require('./payments');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const UPLOAD_DIR = path.join(ROOT, 'uploads');

// ---------- helpers ----------
function siteData() {
  return store.getSite();
}

function withCourseMeta(course) {
  const site = siteData();
  const year = (site.years || []).find((y) => y.id === course.yearId);
  return Object.assign({}, course, { yearName: year ? year.name : '' });
}

function enrichLesson(l) {
  const exam = store.examOfLesson(l.id);
  return Object.assign({}, l, {
    hasExam: !!exam,
    examCount: exam ? exam.questions.length : 0,
    homeworkCount: store.homeworkOfLesson(l.id).length,
  });
}

const HW_ERRORS = {
  name: 'اكتب اسمك صح.',
  phone: 'رقم الموبايل مش صح — اكتبه زي 01012345678.',
  file: 'ارفع صورة أو ملف PDF للحل.',
  type: 'الملف لازم يكون صورة أو PDF.',
  size: 'الملف كبير — أقصى حجم 15 ميجا.',
  lesson: 'الدرس مش موجود.',
  server: 'حصلت مشكلة وقت الرفع، جرب تاني.',
};

function hwBanner(query) {
  if (query.get('hw') === 'ok') {
    return `<div class="banner banner-ok">تم استلام واجبك يا ${views.esc(
      query.get('name') || 'بطل'
    )} ✓ المدرس هيشوفه قريب.</div>`;
  }
  const err = query.get('hwErr');
  if (err) {
    return `<div class="banner banner-err">${views.esc(HW_ERRORS[err] || 'حصلت مشكلة، جرب تاني.')}</div>`;
  }
  return '';
}

function loginUrlFor(url) {
  return '/login?next=' + encodeURIComponent(url.pathname + (url.search || ''));
}

function sendLogin(res, req, url, error) {
  const site = siteData();
  const student = studentAuth.current(req);
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'دخول الطالب',
      body: studentViews.loginPage({
        site,
        student,
        error: error || '',
        phone: url.searchParams.get('phone') || '',
        next: url.searchParams.get('next') || '/',
      }),
    }),
    error ? 401 : 200
  );
}

function sendSetPassword(res, req, url, student, error) {
  const site = siteData();
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'باسورد الحساب',
      body: studentViews.setPasswordPage({
        site,
        student,
        error: error || '',
        first: !studentAuth.hasPassword(student),
        next: url.searchParams.get('next') || '/',
      }),
    }),
    error ? 400 : 200
  );
}

// Pages a student can reach before picking a password.
function passwordFreePath(pathname) {
  return (
    pathname === '/set-password' ||
    pathname === '/logout' ||
    pathname === '/login' ||
    pathname === '/health' ||
    pathname.startsWith('/assets/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  );
}

function deny(res, student, title, text) {
  const site = siteData();
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'مش متاح',
      body: studentViews.lockedPage({ site, student, title, text }),
    }),
    403
  );
}

function notFoundPage(res, student, text) {
  const site = siteData();
  lib.notFound(
    res,
    views.layout({
      site,
      student,
      title: 'مش موجود',
      body: lessonViews.messagePage({
        site,
        title: text || 'الصفحة مش موجودة',
        text: 'اللينك ممكن يكون قديم أو الدرس اتشال.',
        cta: 'ارجع للرئيسية',
        ctaHref: '/',
        code: '404',
      }),
    })
  );
}

function coursesFor(student) {
  const all = store.listCourses().map(withCourseMeta);
  if (!student) return all;
  return all.filter((c) => studentAuth.canAccess(student, c.id));
}

// ---------- public pages ----------
function handleHome(req, res, url, student) {
  const site = siteData();
  const courses = coursesFor(student);
  const lessons = store.listLessons();
  const lessonCounts = {};
  courses.forEach((c) => {
    lessonCounts[c.id] = lessons.filter((l) => l.courseId === c.id);
  });
  const visible = courses.map((c) => c.id);
  const stats = {
    courses: courses.length,
    lessons: student ? lessons.filter((l) => visible.indexOf(l.courseId) !== -1).length : lessons.length,
    exams: student
      ? store.listExams().filter((e) => {
          const l = lessons.find((x) => x.id === e.lessonId);
          return l && visible.indexOf(l.courseId) !== -1;
        }).length
      : store.listExams().length,
  };
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: '',
      active: 'home',
      body: views.homePage({ site, courses, lessonCounts, stats, student }),
    })
  );
}

function handleYear(req, res, yearId, student) {
  const site = siteData();
  const year = (site.years || []).find((y) => y.id === yearId);
  if (!year) return notFoundPage(res, student, 'السنة مش موجودة');
  const courses = coursesFor(student).filter((c) => c.yearId === yearId);
  const lessons = store.listLessons();
  const lessonCounts = {};
  courses.forEach((c) => {
    lessonCounts[c.id] = lessons.filter((l) => l.courseId === c.id);
  });
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: year.name,
      body: views.yearPage({ site, year, courses, lessonCounts, student }),
    })
  );
}

function handleCourse(req, res, courseId, student, url) {
  const site = siteData();
  if (!student) return lib.redirect(res, loginUrlFor(url));
  const raw = store.getCourse(courseId);
  if (!raw) return notFoundPage(res, student, 'الكورس مش موجود');
  if (!studentAuth.canAccess(student, courseId))
    return deny(res, student, 'الكورس ده مش متاح لحسابك', 'الكورس ده مش من الكورسات اللي المدرس فتحها لك. لو محتاجه كلّمه وهو يضيفه لك.');
  const course = withCourseMeta(raw);
  const year = (site.years || []).find((y) => y.id === course.yearId);
  const lessons = store.lessonsOfCourse(courseId).map(enrichLesson);
  const examCount = lessons.filter((l) => l.hasExam).length;
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: course.title,
      body: views.coursePage({ site, course, year, lessons, examCount, student }),
    })
  );
}

function handleLesson(req, res, lessonId, query, student, url) {
  const site = siteData();
  if (!student) return lib.redirect(res, loginUrlFor(url));
  const lesson = store.getLesson(lessonId);
  if (!lesson) return notFoundPage(res, student, 'الدرس مش موجود');
  const courseRaw = store.getCourse(lesson.courseId);
  if (!courseRaw) return notFoundPage(res, student, 'الكورس مش موجود');
  if (!studentAuth.canAccess(student, lesson.courseId))
    return deny(res, student, 'الدرس ده مش متاح لحسابك', 'الدرس ده جوه كورس مش مفتوح لحسابك.');
  const course = withCourseMeta(courseRaw);
  const year = (site.years || []).find((y) => y.id === course.yearId);
  const exam = store.examOfLesson(lesson.id);
  const enriched = enrichLesson(lesson);
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: lesson.title,
      body: lessonViews.lessonPage({
        site,
        lesson: enriched,
        course,
        year,
        exam,
        student,
        banner: hwBanner(query),
      }),
    })
  );
}

// ---------- homework ----------
async function handleHomeworkPost(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  if (!student) return lib.redirect(res, loginUrlFor(url));
  if (!lesson) return lib.redirect(res, '/?hwErr=lesson');
  if (!studentAuth.canAccess(student, lesson.courseId))
    return deny(res, student, 'الدرس ده مش متاح لحسابك', 'الدرس ده جوه كورس مش مفتوح لحسابك.');

  let parsed;
  try {
    const raw = await lib.readBody(req, 16 * 1024 * 1024);
    const ctype = req.headers['content-type'] || '';
    const m = ctype.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!m) return lib.redirect(res, `/lesson/${lessonId}?hwErr=server#homework`);
    parsed = lib.parseMultipart(raw, (m[1] || m[2]).trim());
  } catch (e) {
    return lib.redirect(
      res,
      `/lesson/${lessonId}?hwErr=${e.code === 'TOO_LARGE' ? 'size' : 'server'}#homework`
    );
  }

  const file = parsed.files.file;
  const studentName = student.name;
  const phone = student.phone;

  if (!file || !file.filename || !file.data || file.data.length === 0)
    return lib.redirect(res, `/lesson/${lessonId}?hwErr=file#homework`);
  if (file.data.length > 15 * 1024 * 1024)
    return lib.redirect(res, `/lesson/${lessonId}?hwErr=size#homework`);

  const isPdf = /pdf/i.test(file.contentType) || /\.pdf$/i.test(file.filename);
  const isImg = /^image\//i.test(file.contentType) || /\.(jpe?g|png|heic|webp)$/i.test(file.filename);
  if (!isPdf && !isImg) return lib.redirect(res, `/lesson/${lessonId}?hwErr=type#homework`);

  const hwId = store.id('hw');
  const dir = path.join(UPLOAD_DIR, 'homework', lesson.id);
  fs.mkdirSync(dir, { recursive: true });
  const stored = hwId + '__' + lib.safeName(file.filename);
  fs.writeFileSync(path.join(dir, stored), file.data);

  store.addHomework({
    id: hwId,
    lessonId: lesson.id,
    courseId: lesson.courseId,
    studentId: student.id,
    studentName,
    phone,
    originalName: file.filename,
    storedPath: path.posix.join('homework', lesson.id, stored),
    mime: isPdf ? 'application/pdf' : file.contentType || 'image/*',
    size: file.data.length,
    submittedAt: store.nowISO(),
    status: 'new',
  });

  lib.redirect(res, `/lesson/${lessonId}?hw=ok&name=${encodeURIComponent(studentName)}#homework`);
}

// ---------- exams ----------
function handleExamPage(req, res, lessonId, query, student, url) {
  const site = siteData();
  if (!student) return lib.redirect(res, loginUrlFor(url));
  const lesson = store.getLesson(lessonId);
  if (!lesson) return notFoundPage(res, student, 'الدرس مش موجود');
  if (!studentAuth.canAccess(student, lesson.courseId))
    return deny(res, student, 'الامتحان ده مش متاح لحسابك', 'الامتحان ده جوه كورس مش مفتوح لحسابك.');
  const exam = store.examOfLesson(lesson.id);
  if (!exam) return notFoundPage(res, student, 'مفيش امتحان على الدرس ده');
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'امتحان ' + lesson.title,
      body: lessonViews.examPage({
        site,
        lesson,
        exam,
        student,
        error: query.get('err') ? 'جاوب على كل الأسئلة الأول.' : '',
      }),
    })
  );
}

async function handleExamPost(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  if (!student) return lib.redirect(res, loginUrlFor(url));
  const exam = lesson && store.examOfLesson(lesson.id);
  if (!lesson || !exam) return notFoundPage(res, student, 'الدرس مش موجود');
  if (!studentAuth.canAccess(student, lesson.courseId))
    return deny(res, student, 'الامتحان ده مش متاح لحسابك', 'الامتحان ده جوه كورس مش مفتوح لحسابك.');
  let fields;
  try {
    const raw = await lib.readBody(req, 512 * 1024);
    fields = lib.parseForm(raw);
  } catch (e) {
    return lib.redirect(res, `/lesson/${lessonId}/exam?err=1`);
  }
  const answers = exam.questions.map((q, i) => {
    const v = fields['q_' + i];
    const n = v === undefined ? -1 : parseInt(v, 10);
    return Number.isInteger(n) && n >= 0 && n < q.options.length ? n : -1;
  });
  if (answers.some((a) => a === -1)) return lib.redirect(res, `/lesson/${lessonId}/exam?err=1`);

  const score = answers.reduce((acc, a, i) => acc + (a === exam.questions[i].correct ? 1 : 0), 0);
  const total = exam.questions.length;
  const attempt = store.addAttempt({
    id: store.id('at'),
    examId: exam.id,
    lessonId: lesson.id,
    studentId: student.id,
    studentName: student.name,
    phone: student.phone,
    answers,
    score,
    total,
    percent: Math.round((score / total) * 100),
    submittedAt: store.nowISO(),
  });
  lib.redirect(res, `/attempt/${attempt.id}`);
}

function handleAttempt(req, res, attemptId, student) {
  const site = siteData();
  if (!student) return lib.redirect(res, '/login?next=' + encodeURIComponent('/attempt/' + attemptId));
  const attempt = store.getAttempt(attemptId);
  if (!attempt) return notFoundPage(res, student, 'النتيجة مش موجودة');
  if (attempt.studentId && attempt.studentId !== student.id)
    return deny(res, student, 'النتيجة دي مش بتاعتك', 'كل طالب بيشوف نتيجته هو بس.');
  const exam = store.getExam(attempt.examId);
  const lesson = store.getLesson(attempt.lessonId);
  if (!exam || !lesson) return notFoundPage(res, student, 'الامتحان مش موجود');
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'نتيجة الامتحان',
      body: lessonViews.resultPage({ site, lesson, exam, attempt }),
    })
  );
}

// ---------- guarded files ----------
function handleSheet(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  if (!lesson || !lesson.sheet) return notFoundPage(res, student, 'الشيت مش موجود');
  if (!student) return lib.redirect(res, loginUrlFor(url));
  if (!studentAuth.canAccess(student, lesson.courseId))
    return deny(res, student, 'الشيت ده مش متاح لحسابك', 'الشيت ده جوه كورس مش مفتوح لحسابك.');
  const file = path.join(UPLOAD_DIR, 'sheets', path.basename(decodeURIComponent(lesson.sheet.path)));
  return lib.serveFile(res, file, { download: lesson.sheet.name, cache: 'private, max-age=0' });
}

function handleMedia(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  const video = lesson && lesson.video;
  if (!lesson || !video || video.type !== 'file') return notFoundPage(res, student, 'الفيديو مش موجود');
  if (!student) return lib.redirect(res, loginUrlFor(url));
  if (!studentAuth.canAccess(student, lesson.courseId))
    return deny(res, student, 'الفيديو ده مش متاح لحسابك', 'الفيديو ده جوه كورس مش مفتوح لحسابك.');
  const src = video.src || video.url || '';
  const file = path.join(UPLOAD_DIR, 'videos', path.basename(src));
  return lib.serveFile(res, file, { inline: path.basename(file), cache: 'private, max-age=0' });
}

// ---------- auth routes ----------
async function handleLoginPost(req, res) {
  const raw = await lib.readBody(req, 64 * 1024);
  const fields = lib.parseForm(raw);
  const next = fields.next && fields.next.startsWith('/') ? fields.next : '/';
  const result = studentAuth.signIn(fields.phone, fields.code);
  if (result.error) {
    return lib.redirect(
      res,
      '/login?error=' +
        result.error +
        '&phone=' +
        encodeURIComponent(String(fields.phone || '').slice(0, 20)) +
        '&next=' +
        encodeURIComponent(next)
    );
  }
  const cookie = { 'Set-Cookie': studentAuth.cookieFor(result.student) };
  if (studentAuth.mustSetPassword(result.student)) {
    return lib.redirect(res, '/set-password?first=1&next=' + encodeURIComponent(next), cookie);
  }
  lib.redirect(res, next, cookie);
}

async function handleSetPasswordPost(req, res, student, url) {
  const raw = await lib.readBody(req, 64 * 1024);
  const fields = lib.parseForm(raw);
  const next = fields.next && String(fields.next).startsWith('/') ? String(fields.next) : '/';
  if (!student) return lib.redirect(res, '/login?next=' + encodeURIComponent(next));
  const bad = studentAuth.passwordProblem(fields.password, fields.confirm);
  if (bad) {
    return lib.redirect(res, '/set-password?error=' + bad + '&next=' + encodeURIComponent(next));
  }
  const result = studentAuth.setPassword(student, fields.password);
  if (result.error) {
    return lib.redirect(res, '/set-password?error=' + result.error + '&next=' + encodeURIComponent(next));
  }
  lib.redirect(res, next, { 'Set-Cookie': studentAuth.cookieFor(result.student) });
}

// ---------- static ----------
function handleStatic(res, pathname) {
  if (!pathname.startsWith('/assets/')) return false;
  const base = PUBLIC_DIR;
  const p = path.normalize(path.join(base, decodeURIComponent(pathname.replace('/assets/', 'assets/'))));
  if (!p.startsWith(base)) return lib.notFound(res, 'nope');
  return lib.serveFile(res, p);
}

// ---------- router ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method.toUpperCase();
  const student = studentAuth.current(req);
  // The teacher panel answers on ADMIN_PATH only; /admin itself is dead.
  const ADMIN = lib.adminBase();
  const adminPath =
    pathname === ADMIN || pathname.startsWith(ADMIN + '/')
      ? '/admin' + pathname.slice(ADMIN.length)
      : null;

  try {
    if (student && studentAuth.mustSetPassword(student) && !adminPath && !passwordFreePath(pathname)) {
      const back = pathname + (url.search || '');
      return lib.redirect(res, '/set-password?first=1&next=' + encodeURIComponent(back));
    }

    if (method === 'GET' || method === 'HEAD') {
      if (pathname === '/health') return lib.json(res, { ok: true, uptime: process.uptime() });
      if (pathname === '/favicon.ico')
        return lib.serveFile(res, path.join(PUBLIC_DIR, 'assets', 'logo-64.png'));
      if (pathname.startsWith('/assets/')) {
        const done = handleStatic(res, pathname);
        if (done !== false) return;
      }
      if (pathname === '/login') {
        if (student) return lib.redirect(res, url.searchParams.get('next') || '/');
        return sendLogin(res, req, url, url.searchParams.get('error'));
      }
      if (pathname === '/set-password') {
        if (!student) return lib.redirect(res, loginUrlFor(url));
        return sendSetPassword(res, req, url, student, url.searchParams.get('error'));
      }
      if (pathname === '/') return handleHome(req, res, url, student);
      if (pathname.startsWith('/year/'))
        return handleYear(req, res, decodeURIComponent(pathname.slice(6)), student);
      if (pathname.startsWith('/course/'))
        return handleCourse(req, res, decodeURIComponent(pathname.slice(8)), student, url);
      let m = pathname.match(/^\/sheet\/([^/]+)$/);
      if (m) return handleSheet(req, res, decodeURIComponent(m[1]), student, url);
      m = pathname.match(/^\/media\/([^/]+)$/);
      if (m) return handleMedia(req, res, decodeURIComponent(m[1]), student, url);
      m = pathname.match(/^\/lesson\/([^/]+)\/exam$/);
      if (m) return handleExamPage(req, res, decodeURIComponent(m[1]), url.searchParams, student, url);
      m = pathname.match(/^\/lesson\/([^/]+)$/);
      if (m) return handleLesson(req, res, decodeURIComponent(m[1]), url.searchParams, student, url);
      m = pathname.match(/^\/attempt\/([^/]+)$/);
      if (m) return handleAttempt(req, res, decodeURIComponent(m[1]), student);
      if (pathname === '/subscribe') return payments.sendSubscribe(req, res, store.getSite(), {});
      m = pathname.match(/^\/subscribe\/order\/([A-Za-z0-9_]+)$/);
      if (m) return payments.sendOrder(req, res, store.getSite(), m[1]);
      if (adminPath) return adminRoutes.handle(req, res, { url, pathname: adminPath, method });
      return notFoundPage(res, student);
    }

    if (method === 'POST') {
      if (pathname === '/login') return handleLoginPost(req, res);
      if (pathname === '/set-password') return handleSetPasswordPost(req, res, student, url);
      if (pathname === '/logout') {
        return lib.redirect(res, '/', { 'Set-Cookie': studentAuth.clearCookie() });
      }
      let m = pathname.match(/^\/lesson\/([^/]+)\/homework$/);
      if (m) return handleHomeworkPost(req, res, decodeURIComponent(m[1]), student, url);
      m = pathname.match(/^\/lesson\/([^/]+)\/exam$/);
      if (m) return handleExamPost(req, res, decodeURIComponent(m[1]), student, url);
      if (pathname === '/subscribe') return payments.handleSubscribePost(req, res, store.getSite());
      if (adminPath) return adminRoutes.handle(req, res, { url, pathname: adminPath, method });
    }

    return notFoundPage(res, student);
  } catch (err) {
    console.error('[error]', req.method, req.url, err && err.stack ? err.stack : err);
    if (!res.headersSent) {
      lib.send(res, 500, 'حصل خطأ في السيرفر', { 'Content-Type': 'text/html; charset=utf-8' });
    } else {
      try {
        res.end();
      } catch (e) {}
    }
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log('Science Genius platform running on http://' + HOST + ':' + PORT);
  });
}

module.exports = server;
