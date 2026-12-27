'use strict';
// Science Genius teaching platform — plain Node server, no dependencies.
const http = require('http');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const lib = require('./lib');
const views = require('./views');
const lessonViews = require('./views-lesson');
const cloud = require('./cloud');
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

function isSecure(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'https' || !!req.socket.encrypted;
}

// Pages a student can reach before picking a password.
function passwordFreePath(pathname) {
  return (
    pathname === '/set-password' ||
    pathname === '/logout' ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/health' ||
    pathname.startsWith('/assets/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  );
}

// Pages an account can reach while it waits for the teacher to approve it.
function pendingFreePath(pathname) {
  return (
    pathname === '/pending' ||
    pathname === '/set-password' ||
    pathname === '/logout' ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/health' ||
    pathname.startsWith('/assets/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  );
}

function sendSignup(res, req, url, error) {
  const site = siteData();
  lib.html(
    res,
    views.layout({
      site,
      title: 'اعمل حسابك',
      body: studentViews.signupPage({
        site,
        error: error || '',
        values: {
          name: url.searchParams.get('name') || '',
          phone: url.searchParams.get('phone') || '',
        },
      }),
    }),
    error ? 400 : 200
  );
}

function sendPending(res, req, url, student) {
  const site = siteData();
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'حسابك مستني الموافقة',
      body: studentViews.pendingPage({ site, student }),
    })
  );
}

function sendCode(res, req, url, student) {
  const site = siteData();
  const grants = studentAuth.activeGrants(student.id).map((g) => ({
    label: studentAuth.grantTargetLabel(g),
    expiresAt: g.expiresAt,
  }));
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'كود فتح',
      body: studentViews.codePage({
        site,
        student,
        grants,
        error: url.searchParams.get('error') || '',
        notice: url.searchParams.get('notice') || '',
      }),
    })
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
  return all.filter((c) => studentAuth.canOpenCourse(student, c.id));
}

// ---------- lesson gating ----------
// A course can lock each lesson behind the one before it: hand in the homework
// and reach the pass mark on the exam, then the next one opens.
function courseLessonsOrdered(courseId) {
  return store
    .lessonsOfCourse(courseId)
    .slice()
    .sort((a, b) => (a.order || 1) - (b.order || 1));
}

function gateFor(course) {
  const g = (course && course.gate) || {};
  return {
    enabled: g.enabled !== false,
    passScore: Number.isFinite(Number(g.passScore)) && Number(g.passScore) >= 0 ? Number(g.passScore) : 60,
    requireHomework: g.requireHomework !== false,
  };
}

function lessonDone(student, lesson, gate) {
  const hw = store.listHomework().some((h) => h.studentId === student.id && h.lessonId === lesson.id);
  const best = store
    .listAttempts()
    .filter((a) => a.studentId === student.id && a.lessonId === lesson.id)
    .reduce((m, a) => Math.max(m, a.percent || 0), 0);
  const exam = store.examOfLesson(lesson.id);
  const hwOk = !gate.requireHomework || hw;
  const examOk = !exam ? true : best >= gate.passScore;
  return { hwOk, examOk, ok: hwOk && examOk, best, hasHw: hw, hasExam: !!exam, passScore: gate.passScore };
}

function unlockState(student, lesson) {
  if (!student || !lesson) return { unlocked: true };
  const course = store.getCourse(lesson.courseId);
  const gate = gateFor(course);
  if (!gate.enabled) return { unlocked: true };
  const ls = courseLessonsOrdered(lesson.courseId);
  const i = ls.findIndex((l) => l.id === lesson.id);
  if (i <= 0) return { unlocked: true };
  const prev = ls[i - 1];
  const d = lessonDone(student, prev, gate);
  return d.ok ? { unlocked: true } : { unlocked: false, prev, need: d };
}

function lockedPage(res, student, lesson, st) {
  const site = siteData();
  const need = st.need || {};
  const bits = [];
  if (need.hasExam && !need.examOk) bits.push('تجيب ' + need.passScore + '% فى امتحان «' + st.prev.title + '»');
  if (need.hasHw === false && !need.hwOk) bits.push('تسلّم واجب «' + st.prev.title + '»');
  if (need.hasHw && !need.hwOk) bits.push('تسلّم واجب «' + st.prev.title + '»');
  const course = store.getCourse(lesson.courseId);
  return lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'الدرس مقفول',
      body: lessonViews.lockedPage({
        lesson,
        course,
        prev: st.prev,
        reasons: bits.length ? bits : ['تخلّص الدرس اللى قبله'],
      }),
    })
  );
}

// What a signed-in student has actually done, counted from their own homework
// and exam attempts. Two steps per lesson: hand in the homework, sit the exam.
function buildProgress(student, courses, lessons) {
  if (!student) return null;
  const hw = new Set(
    store
      .listHomework()
      .filter((h) => h.studentId === student.id)
      .map((h) => h.lessonId)
  );
  const attempts = store.listAttempts().filter((a) => a.studentId === student.id);
  const sat = new Set(attempts.map((a) => a.lessonId));
  const byId = {};
  lessons.forEach((l) => (byId[l.id] = l));

  let total = 0;
  let done = 0;
  let next = null;
  const perCourse = {};

  courses.forEach((c) => {
    const ls = lessons
      .filter((l) => l.courseId === c.id)
      .sort((a, b) => (a.order || 1) - (b.order || 1));
    let cTotal = 0;
    let cDone = 0;
    ls.forEach((l) => {
      cTotal += 2;
      if (hw.has(l.id)) cDone += 1;
      if (sat.has(l.id)) cDone += 1;
      if (!next && (!hw.has(l.id) || !sat.has(l.id))) {
        next = { lessonId: l.id, lessonTitle: l.title, courseTitle: c.title };
      }
    });
    perCourse[c.id] = cTotal ? Math.round((cDone / cTotal) * 100) : 0;
    total += cTotal;
    done += cDone;
  });

  const newest = attempts[0];
  const last =
    newest && byId[newest.lessonId]
      ? {
          lessonTitle: byId[newest.lessonId].title,
          percent: Math.round(newest.percent || 0),
        }
      : null;

  return {
    total,
    done,
    pct: total ? Math.round((done / total) * 100) : 0,
    next,
    perCourse,
    last,
  };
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
      body: views.homePage({
        site,
        courses,
        lessonCounts,
        stats,
        student,
        progress: buildProgress(student, courses, lessons),
      }),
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
  if (!studentAuth.canOpenCourse(student, courseId))
    return deny(res, student, 'الكورس ده مش متاح لحسابك', 'الكورس ده مش من الكورسات اللي المدرس فتحها لك. لو محتاجه كلّمه وهو يضيفه لك.');
  const course = withCourseMeta(raw);
  const year = (site.years || []).find((y) => y.id === course.yearId);
  const allLessons = store.lessonsOfCourse(courseId).map(enrichLesson);
  // A code can open one lesson inside a course the account does not own, so the
  // course page lists only what this account can actually open.
  const wholeCourse = studentAuth.canAccess(student, courseId);
  const lessons = wholeCourse
    ? allLessons
    : allLessons.filter((l) => studentAuth.canOpenLesson(student, l));
  const examCount = lessons.filter((l) => l.hasExam).length;
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: course.title,
      body: views.coursePage({
        site,
        course,
        year,
        lessons,
        examCount,
        student,
        locks: (() => {
          const m = {};
          lessons.forEach((l) => {
            const st = unlockState(student, l);
            m[l.id] = st.unlocked ? null : st.prev.title;
          });
          return m;
        })(),
      }),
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
  if (!studentAuth.canOpenLesson(student, lesson))
    return deny(res, student, 'الدرس ده مش متاح لحسابك', 'الدرس ده جوه كورس مش مفتوح لحسابك.');
  const course = withCourseMeta(courseRaw);
  const year = (site.years || []).find((y) => y.id === course.yearId);
  const gateState = unlockState(student, lesson);
  if (!gateState.unlocked) return lockedPage(res, student, lesson, gateState);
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
function handleHomeworkPage(req, res, lessonId, query, student, url) {
  const site = siteData();
  if (!student) return lib.redirect(res, loginUrlFor(url));
  const lesson = store.getLesson(lessonId);
  if (!lesson) return notFoundPage(res, student, 'الدرس مش موجود');
  const gateState = unlockState(student, lesson);
  if (!gateState.unlocked) return lockedPage(res, student, lesson, gateState);
  const courseRaw = store.getCourse(lesson.courseId);
  if (!courseRaw) return notFoundPage(res, student, 'الكورس مش موجود');
  if (!studentAuth.canOpenLesson(student, lesson))
    return deny(res, student, 'الدرس ده مش متاح لحسابك', 'الدرس ده جوه كورس مش مفتوح لحسابك.');
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'واجب ' + lesson.title,
      body: lessonViews.homeworkPage({
        site,
        lesson: enrichLesson(lesson),
        course: withCourseMeta(courseRaw),
        student,
        banner: hwBanner(query),
      }),
    })
  );
}

async function handleHomeworkPost(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  if (!student) return lib.redirect(res, loginUrlFor(url));
  if (!lesson) return lib.redirect(res, '/?hwErr=lesson');
  if (!studentAuth.canOpenLesson(student, lesson))
    return deny(res, student, 'الدرس ده مش متاح لحسابك', 'الدرس ده جوه كورس مش مفتوح لحسابك.');

  let parsed;
  try {
    const raw = await lib.readBody(req, 16 * 1024 * 1024);
    const ctype = req.headers['content-type'] || '';
    const m = ctype.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!m) return lib.redirect(res, `/lesson/${lessonId}/homework?hwErr=server#homework`);
    parsed = lib.parseMultipart(raw, (m[1] || m[2]).trim());
  } catch (e) {
    return lib.redirect(
      res,
      `/lesson/${lessonId}/homework?hwErr=${e.code === 'TOO_LARGE' ? 'size' : 'server'}#homework`
    );
  }

  const file = parsed.files.file;
  const studentName = student.name;
  const phone = student.phone;

  if (!file || !file.filename || !file.data || file.data.length === 0)
    return lib.redirect(res, `/lesson/${lessonId}/homework?hwErr=file#homework`);
  if (file.data.length > 15 * 1024 * 1024)
    return lib.redirect(res, `/lesson/${lessonId}/homework?hwErr=size#homework`);

  const isPdf = /pdf/i.test(file.contentType) || /\.pdf$/i.test(file.filename);
  const isImg = /^image\//i.test(file.contentType) || /\.(jpe?g|png|heic|webp)$/i.test(file.filename);
  if (!isPdf && !isImg) return lib.redirect(res, `/lesson/${lessonId}/homework?hwErr=type#homework`);

  const hwId = store.id('hw');
  const dir = path.join(UPLOAD_DIR, 'homework', lesson.id);
  fs.mkdirSync(dir, { recursive: true });
  const stored = hwId + '__' + lib.safeName(file.filename);
  fs.writeFileSync(path.join(dir, stored), file.data);
  cloud.touch();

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

  lib.redirect(res, `/lesson/${lessonId}/homework?hw=ok&name=${encodeURIComponent(studentName)}#homework`);
}

// ---------- exams ----------
function handleExamPage(req, res, lessonId, query, student, url) {
  const site = siteData();
  if (!student) return lib.redirect(res, loginUrlFor(url));
  const lesson = store.getLesson(lessonId);
  if (!lesson) return notFoundPage(res, student, 'الدرس مش موجود');
  const gateState = unlockState(student, lesson);
  if (!gateState.unlocked) return lockedPage(res, student, lesson, gateState);
  if (!studentAuth.canOpenLesson(student, lesson))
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
  if (!studentAuth.canOpenLesson(student, lesson))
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
function handleSheetView(req, res, lessonId, student, url) {
  const site = siteData();
  if (!student) return lib.redirect(res, loginUrlFor(url));
  const lesson = store.getLesson(lessonId);
  if (!lesson || !lesson.sheet) return notFoundPage(res, student, 'الشيت مش موجود');
  const courseRaw = store.getCourse(lesson.courseId);
  if (!courseRaw) return notFoundPage(res, student, 'الكورس مش موجود');
  if (!studentAuth.canOpenLesson(student, lesson))
    return deny(res, student, 'الشيت ده مش متاح لحسابك', 'الشيت ده جوه كورس مش مفتوح لحسابك.');
  lib.html(
    res,
    views.layout({
      site,
      student,
      title: 'شيت ' + lesson.title,
      body: lessonViews.sheetViewPage({
        site,
        lesson,
        course: withCourseMeta(courseRaw),
        student,
      }),
    })
  );
}

function handleAudio(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  if (!lesson || !lesson.audio) return notFoundPage(res, student, 'الصوت مش موجود');
  if (!student) return lib.redirect(res, loginUrlFor(url));
  if (!studentAuth.canOpenLesson(student, lesson))
    return deny(res, student, 'الصوت ده مش متاح لحسابك', 'الدرس ده جوه كورس مش مفتوح لحسابك.');
  const file = path.join(UPLOAD_DIR, 'audio', path.basename(decodeURIComponent(lesson.audio.path)));
  return lib.serveFile(res, file, { inline: lesson.audio.name || 'lesson.m4a', cache: 'private, max-age=0' });
}

function handleSheet(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  if (!lesson || !lesson.sheet) return notFoundPage(res, student, 'الشيت مش موجود');
  if (!student) return lib.redirect(res, loginUrlFor(url));
  if (!studentAuth.canOpenLesson(student, lesson))
    return deny(res, student, 'الشيت ده مش متاح لحسابك', 'الشيت ده جوه كورس مش مفتوح لحسابك.');
  const file = path.join(UPLOAD_DIR, 'sheets', path.basename(decodeURIComponent(lesson.sheet.path)));
  const inline = url && url.searchParams.get('view') === '1';
  return lib.serveFile(
    res,
    file,
    inline
      ? { inline: lesson.sheet.name || 'sheet.pdf', cache: 'private, max-age=0' }
      : { download: lesson.sheet.name, cache: 'private, max-age=0' }
  );
}

function handleMedia(req, res, lessonId, student, url) {
  const lesson = store.getLesson(lessonId);
  const video = lesson && lesson.video;
  if (!lesson || !video || video.type !== 'file') return notFoundPage(res, student, 'الفيديو مش موجود');
  if (!student) return lib.redirect(res, loginUrlFor(url));
  if (!studentAuth.canOpenLesson(student, lesson))
    return deny(res, student, 'الفيديو ده مش متاح لحسابك', 'الفيديو ده جوه كورس مش مفتوح لحسابك.');
  const src = video.src || video.url || '';
  const file = path.join(UPLOAD_DIR, 'videos', path.basename(src));
  return lib.serveFile(res, file, { inline: path.basename(file), cache: 'private, max-age=0' });
}

// ---------- auth routes ----------
async function handleSignupPost(req, res) {
  const ip = req.socket.remoteAddress || '';
  if (!signupAllowed(ip)) return lib.redirect(res, '/signup?error=throttled');
  const raw = await lib.readBody(req, 64 * 1024);
  const fields = lib.parseForm(raw);
  const result = studentAuth.signUp({
    name: fields.name,
    phone: fields.phone,
    nationalId: fields.nationalId,
    password: fields.password,
    confirm: fields.confirm,
    noNid: fields.noNid === '1',
  });
  if (result.error) {
    // Only their own name and phone travel in the URL; never the national ID.
    return lib.redirect(
      res,
      '/signup?error=' +
        encodeURIComponent(result.error) +
        '&name=' +
        encodeURIComponent(String(fields.name || '').slice(0, 80)) +
        '&phone=' +
        encodeURIComponent(String(fields.phone || '').slice(0, 20))
    );
  }
  const cookie = { 'Set-Cookie': studentAuth.cookieFor(result.student, isSecure(req)) };
  const next = studentAuth.isApproved(result.student) ? '/' : '/pending';
  lib.redirect(res, next, cookie);
}

async function handleCodePost(req, res, student, url) {
  if (!student) return lib.redirect(res, '/login?next=' + encodeURIComponent('/code'));
  const raw = await lib.readBody(req, 32 * 1024);
  const fields = lib.parseForm(raw);
  const result = studentAuth.redeemCode(student, fields.code);
  if (result.error) return lib.redirect(res, '/code?error=' + encodeURIComponent(result.error));
  const g = result.grant;
  const notice =
    'الكود اتفعّل ✓ ' +
    studentAuth.grantTargetLabel(g) +
    (g.expiresAt ? ' — مفتوح لحد ' + views.fmtDate(g.expiresAt) : ' — مفتوح لحد ما المدرس يقفله');
  lib.redirect(res, '/code?notice=' + encodeURIComponent(notice));
}

async function handleLoginPost(req, res) {
  const raw = await lib.readBody(req, 64 * 1024);
  const fields = lib.parseForm(raw);
  const next = fields.next && fields.next.startsWith('/') ? fields.next : '/';
  const result = studentAuth.signIn(fields.phone, fields.password, req.socket.remoteAddress || '');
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
  const cookie = { 'Set-Cookie': studentAuth.cookieFor(result.student, isSecure(req)) };
  if (studentAuth.mustSetPassword(result.student)) {
    return lib.redirect(res, '/set-password?first=1&next=' + encodeURIComponent(next), cookie);
  }
  if (!studentAuth.isApproved(result.student)) {
    return lib.redirect(res, '/pending', cookie);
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
  lib.redirect(res, next, { 'Set-Cookie': studentAuth.cookieFor(result.student, isSecure(req)) });
}

// A speed bump only: an account does nothing until the teacher approves it, so
// the cap just stops a script filling the panel with junk signups.
const signupHits = new Map();
function signupAllowed(ip) {
  const now = Date.now();
  const rec = signupHits.get(ip) || { n: 0, until: now + 3600000 };
  if (now > rec.until) {
    rec.n = 0;
    rec.until = now + 3600000;
  }
  rec.n += 1;
  signupHits.set(ip, rec);
  if (signupHits.size > 2000) signupHits.clear();
  return rec.n <= 40;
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

    // An account the teacher has not verified yet can sign in, but sees nothing
    // until he approves it.
    if (student && !studentAuth.isApproved(student) && !adminPath && !pendingFreePath(pathname)) {
      return lib.redirect(res, '/pending');
    }

    if (method === 'GET' || method === 'HEAD') {
      if (pathname === '/health') return lib.json(res, { ok: true, uptime: process.uptime() });
      if (pathname === '/favicon.ico')
        return lib.serveFile(res, path.join(PUBLIC_DIR, 'assets', 'logo-64.png'));
      if (pathname.startsWith('/assets/')) {
        const done = handleStatic(res, pathname);
        if (done !== false) return;
      }
      if (pathname === '/signup') {
        if (student) return lib.redirect(res, '/');
        return sendSignup(res, req, url, url.searchParams.get('error'));
      }
      if (pathname === '/login') {
        if (student) return lib.redirect(res, url.searchParams.get('next') || '/');
        return sendLogin(res, req, url, url.searchParams.get('error'));
      }
      if (pathname === '/set-password') {
        if (!student) return lib.redirect(res, loginUrlFor(url));
        return sendSetPassword(res, req, url, student, url.searchParams.get('error'));
      }
      if (pathname === '/pending') {
        if (!student) return lib.redirect(res, loginUrlFor(url));
        return sendPending(res, req, url, student);
      }
      if (pathname === '/code') {
        if (!student) return lib.redirect(res, loginUrlFor(url));
        return sendCode(res, req, url, student);
      }
      if (pathname === '/') return handleHome(req, res, url, student);
      if (pathname.startsWith('/year/'))
        return handleYear(req, res, decodeURIComponent(pathname.slice(6)), student);
      if (pathname.startsWith('/course/'))
        return handleCourse(req, res, decodeURIComponent(pathname.slice(8)), student, url);
      let m = pathname.match(/^\/sheet\/([^/]+)$/);
      if (m) return handleSheet(req, res, decodeURIComponent(m[1]), student, url);
      m = pathname.match(/^\/audio\/([^/]+)$/);
      if (m) return handleAudio(req, res, decodeURIComponent(m[1]), student, url);
      m = pathname.match(/^\/sheet\/([^/]+)\/view$/);
      if (m) return handleSheetView(req, res, decodeURIComponent(m[1]), student, url);
      m = pathname.match(/^\/media\/([^/]+)$/);
      if (m) return handleMedia(req, res, decodeURIComponent(m[1]), student, url);
      m = pathname.match(/^\/lesson\/([^/]+)\/exam$/);
      if (m) return handleExamPage(req, res, decodeURIComponent(m[1]), url.searchParams, student, url);
      m = pathname.match(/^\/lesson\/([^/]+)\/homework$/);
      if (m) return handleHomeworkPage(req, res, decodeURIComponent(m[1]), url.searchParams, student, url);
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
      if (pathname === '/signup') return handleSignupPost(req, res);
      if (pathname === '/login') return handleLoginPost(req, res);
      if (pathname === '/set-password') return handleSetPasswordPost(req, res, student, url);
      if (pathname === '/code') return handleCodePost(req, res, student, url);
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
  // Restore the real data before answering anyone: a fresh container only has
  // the snapshot from the image.
  cloud
    .pull()
    .catch((e) => console.error('[cloud] boot pull failed:', e && e.message))
    .then(() => {
      cloud.start();
      server.listen(PORT, HOST, () => {
        console.log('Science Genius platform running on http://' + HOST + ':' + PORT);
      });
    });
}

module.exports = server;
