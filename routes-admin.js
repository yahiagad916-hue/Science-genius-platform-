'use strict';
const A = require('./lib').adminBase(); // teacher panel base path (ADMIN_PATH)
// Teacher side: auth, dashboard, lessons, courses, homework inbox, settings.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const lib = require('./lib');
const views = require('./views');
const adminViews = require('./views-admin');
const studentsViews = require('./views-admin-students');
const studentAuth = require('./student-auth');
const payments = require('./payments');

const ROOT = __dirname;
const cloud = require('./cloud');
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const COOKIE = 'sg_admin';

const attempts = new Map(); // ip -> { count, until }
// A temporary password is shown to the teacher exactly once, right after it is
// made. It lives here and never in a URL, a log or the page source.
const tempPw = new Map(); // studentId -> password

function renderStudentForm(res, site, opts) {
  const o = opts || {};
  return lib.html(
    res,
    views.layout({
      admin: true,
      site,
      title: o.student ? 'تعديل طالب' : 'إضافة طالب',
      body: studentsViews.studentForm({
        site,
        student: o.student || null,
        courses: store.listCourses(),
        lessons: store.listLessons(),
        codes: store.listCodes(),
        error: o.error || '',
        notice: o.notice || '',
        tempPassword: o.tempPassword || '',
      }),
    }),
    o.status || 200
  );
}

// Reads the national ID off a form and returns the fields to store, or an error
// the teacher can fix. An empty box is allowed: some students under 15 have no
// national ID yet.
function nidPatch(fields, excludeId) {
  const raw = String(fields.nationalId || '').trim();
  if (!raw) {
    return { nationalId: null, nationalIdMissing: true, birthDate: null, governorate: '', gender: '' };
  }
  const parsed = studentAuth.parseNid(raw);
  if (parsed.error) return { error: 'الرقم القومي مش مظبوط — لازم ١٤ رقم وتاريخ ميلاد صحيح.' };
  const clash = store
    .listStudents()
    .find((s) => s.id !== excludeId && studentAuth.normNid(s.nationalId) === parsed.nid);
  if (clash) return { error: 'الرقم القومي ده مسجل على ' + clash.name + '.' };
  return {
    nationalId: parsed.nid,
    nationalIdMissing: false,
    birthDate: parsed.birthDate,
    governorate: parsed.governorate,
    gender: parsed.gender,
  };
}

function adminCode(site) {
  return process.env.ADMIN_CODE || (site && site.adminCode) || 'genius2026';
}

function isAuthed(req, site) {
  const cookies = lib.parseCookies(req);
  const token = cookies[COOKIE];
  if (!token) return false;
  return token === lib.hmac(store.sessionSecret(), adminCode(site));
}

function authCookie(site) {
  const value = lib.hmac(store.sessionSecret(), adminCode(site));
  return (
    COOKIE +
    '=' +
    value +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    60 * 60 * 24 * 7
  );
}

function tabOf(url) {
  const t = url.searchParams.get('tab');
  return ['lessons', 'courses', 'students', 'homework', 'orders', 'settings'].includes(t) ? t : 'lessons';
}

function dashboard(req, res, site, notice, error) {
  const url = new URL(req.url, 'http://x');
  const courses = store.listCourses();
  const lessons = store.listLessons().map((l) => {
    const exam = store.examOfLesson(l.id);
    return Object.assign({}, l, { hasExam: !!exam, examCount: exam ? exam.questions.length : 0 });
  });
  const homework = store.listHomework();
  const stats = {
    courses: courses.length,
    lessons: lessons.length,
    homework: homework.length,
    attempts: store.listAttempts().length,
    pendingOrders: store.listOrders().filter((o) => o.status === 'pending').length,
  };
  lib.html(
    res,
    views.layout({ admin: true,
      site,
      title: 'لوحة المدرس',
      body: adminViews.adminPage({
        site,
        tab: tabOf(url),
        courses,
        lessons,
        homework,
        attempts: store.listAttempts(),
        students: store.listStudents(),
        codes: store.listCodes(),
        orders: store.listOrders(),
        stats,
        notice: notice || url.searchParams.get('notice') || '',
      }),
    })
  );
}

function loginPage(req, res, site, error) {
  lib.html(
    res,
    views.layout({ admin: true,
      site,
      title: 'لوحة المدرس',
      body: adminViews.loginPage({ site, error }),
    })
  );
}

function parseExamJson(raw) {
  let list;
  try {
    list = JSON.parse(raw || '[]');
  } catch (e) {
    return { questions: [], error: 'صيغة أسئلة الامتحان مش مفهومة، جرب تاني.' };
  }
  if (!Array.isArray(list)) return { questions: [], error: 'صيغة أسئلة الامتحان مش مفهومة.' };
  const questions = [];
  for (const item of list) {
    const q = String((item && item.q) || '').trim();
    const options = ((item && item.options) || []).map((o) => String(o || '').trim());
    const filled = options.filter(Boolean);
    const correct = Number(item && item.correct);
    if (!q) continue;
    if (filled.length < 2) continue;
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) continue;
    if (!options[correct]) continue;
    questions.push({
      q,
      options,
      correct,
      explain: String((item && item.explain) || '').trim(),
    });
  }
  return { questions, error: '' };
}

function saveSheetFile(lessonId, file) {
  if (!file || !file.filename || !file.data || !file.data.length) return null;
  const isPdf = /pdf/i.test(file.contentType) || /\.pdf$/i.test(file.filename);
  if (!isPdf) return { error: 'الشيت لازم يكون PDF.' };
  if (file.data.length > 30 * 1024 * 1024) return { error: 'ملف الشيت كبير — أقصى حجم 30 ميجا.' };
  const dir = path.join(UPLOAD_DIR, 'sheets');
  fs.mkdirSync(dir, { recursive: true });
  const stored = lessonId + '-' + lib.safeName(file.filename);
  fs.writeFileSync(path.join(dir, stored), file.data);
  cloud.touch();
  return {
    sheet: {
      path: '/uploads/sheets/' + encodeURIComponent(stored),
      name: file.filename,
      size: file.data.length,
      storedAt: store.nowISO(),
    },
  };
}

function saveAudioFile(lessonId, file) {
  if (!file || !file.filename || !file.data || !file.data.length) return null;
  const isAudio =
    /^audio\//i.test(file.contentType || '') || /\.(mp3|m4a|aac|wav|ogg|opus)$/i.test(file.filename);
  if (!isAudio) return { error: 'ملف الصوت لازم يكون mp3 أو m4a أو wav.' };
  if (file.data.length > 40 * 1024 * 1024) return { error: 'ملف الصوت كبير — أقصى حجم 40 ميجا.' };
  const dir = path.join(UPLOAD_DIR, 'audio');
  fs.mkdirSync(dir, { recursive: true });
  const stored = lessonId + '-' + lib.safeName(file.filename);
  fs.writeFileSync(path.join(dir, stored), file.data);
  cloud.touch();
  return {
    audio: {
      path: '/uploads/audio/' + encodeURIComponent(stored),
      name: file.filename,
      size: file.data.length,
      storedAt: store.nowISO(),
    },
  };
}

async function readMultipart(req, limit) {
  const raw = await lib.readBody(req, limit || 32 * 1024 * 1024);
  const ctype = req.headers['content-type'] || '';
  const m = ctype.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) return { fields: lib.parseForm(raw), files: {} };
  return lib.parseMultipart(raw, (m[1] || m[2]).trim());
}

async function handle(req, res, ctx) {
  const { url, pathname, method } = ctx;
  const site = store.getSite();

  // ---- login ----
  if (pathname === '/admin/login' && method === 'POST') {
    const ip = (req.socket.remoteAddress || '') + '';
    const rec = attempts.get(ip) || { count: 0, until: 0 };
    if (rec.count >= 10 && Date.now() < rec.until) {
      return loginPage(req, res, site, 'محاولات كتير — استنى 10 دقايق وجرب تاني.');
    }
    const raw = await lib.readBody(req, 64 * 1024);
    const fields = lib.parseForm(raw);
    if (String(fields.code || '').trim() === adminCode(site)) {
      attempts.delete(ip);
      return lib.redirect(res, `${A}`, { 'Set-Cookie': authCookie(site) });
    }
    attempts.set(ip, { count: rec.count + 1, until: Date.now() + 10 * 60 * 1000 });
    return loginPage(req, res, site, 'الكود غلط.');
  }

  if (pathname === '/admin/logout' && method === 'POST') {
    return lib.redirect(res, `${A}`, {
      'Set-Cookie': COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    });
  }

  const authed = isAuthed(req, site);
  if (!authed) {
    if (method === 'GET' && pathname === '/admin') return loginPage(req, res, site, '');
    return loginPage(req, res, site, 'ادخل الكود الأول.');
  }

  // ---- dashboard ----
  if (method === 'GET' && pathname === '/admin') return dashboard(req, res, site);

  // ---- lesson forms ----
  if (method === 'GET' && pathname === '/admin/lesson/new') {
    return lib.html(
      res,
      views.layout({ admin: true,
        site,
        title: 'إضافة درس',
        body: adminViews.lessonForm({ site, courses: store.listCourses(), lesson: null, exam: null }),
      })
    );
  }

  let m = pathname.match(/^\/admin\/lesson\/([^/]+)\/edit$/);
  if (method === 'GET' && m) {
    const lesson = store.getLesson(decodeURIComponent(m[1]));
    if (!lesson) return lib.redirect(res, `${A}?tab=lessons`);
    return lib.html(
      res,
      views.layout({ admin: true,
        site,
        title: 'تعديل درس',
        body: adminViews.lessonForm({
          site,
          courses: store.listCourses(),
          lesson,
          exam: store.examOfLesson(lesson.id),
        }),
      })
    );
  }

  if (method === 'POST' && pathname === '/admin/lesson') {
    const { fields, files } = await readMultipart(req);
    const title = String(fields.title || '').trim();
    if (!title) return lib.redirect(res, `${A}/lesson/new?err=title`);
    const lessonId = store.id('ls');
    const examParsed = parseExamJson(fields.examJson);
    const sheetRes = saveSheetFile(lessonId, files.sheet);
    if (sheetRes && sheetRes.error) return lib.redirect(res, `${A}/lesson/new?err=sheet`);
    const audioRes = saveAudioFile(lessonId, files.audio);
    const lesson = {
      id: lessonId,
      courseId: fields.courseId || (store.listCourses()[0] || {}).id,
      title,
      description: String(fields.description || '').trim(),
      order: Number(fields.order) || store.lessonsOfCourse(fields.courseId).length + 1,
      video: lib.parseVideo(fields.videoUrl),
      sheet: sheetRes ? sheetRes.sheet : null,
      audio: audioRes && audioRes.audio ? audioRes.audio : null,
      createdAt: store.nowISO(),
    };
    store.saveLesson(lesson);
    if (examParsed.questions.length) {
      store.saveExam({
        id: store.id('ex'),
        lessonId,
        title: 'امتحان ' + title,
        questions: examParsed.questions,
        passScore: 50,
        createdAt: store.nowISO(),
      });
    }
    return lib.redirect(res, `${A}?tab=lessons&notice=` + encodeURIComponent('تم إضافة الدرس ✓'));
  }

  m = pathname.match(/^\/admin\/lesson\/([^/]+)$/);
  if (method === 'POST' && m) {
    const lessonId = decodeURIComponent(m[1]);
    const existing = store.getLesson(lessonId);
    if (!existing) return lib.redirect(res, `${A}?tab=lessons`);
    const { fields, files } = await readMultipart(req);
    const sheetRes = saveSheetFile(lessonId, files.sheet);
    const audioRes = saveAudioFile(lessonId, files.audio);
    if (sheetRes && sheetRes.error) {
      return lib.redirect(res, `${A}/lesson/` + lessonId + '/edit?err=sheet');
    }
    const updated = Object.assign({}, existing, {
      courseId: fields.courseId || existing.courseId,
      title: String(fields.title || existing.title).trim(),
      description: String(fields.description || '').trim(),
      order: Number(fields.order) || existing.order,
      video: lib.parseVideo(fields.videoUrl),
      sheet: sheetRes ? sheetRes.sheet : existing.sheet,
      audio: audioRes && audioRes.audio ? audioRes.audio : existing.audio,
      updatedAt: store.nowISO(),
    });
    store.saveLesson(updated);
    const examParsed = parseExamJson(fields.examJson);
    if (examParsed.questions.length) {
      const prev = store.examOfLesson(lessonId);
      store.saveExam({
        id: prev ? prev.id : store.id('ex'),
        lessonId,
        title: 'امتحان ' + updated.title,
        questions: examParsed.questions,
        passScore: 50,
        createdAt: prev ? prev.createdAt : store.nowISO(),
        updatedAt: store.nowISO(),
      });
    } else {
      store.deleteExamOfLesson(lessonId);
    }
    return lib.redirect(res, `${A}?tab=lessons&notice=` + encodeURIComponent('تم حفظ الدرس ✓'));
  }

  m = pathname.match(/^\/admin\/lesson\/([^/]+)\/delete$/);
  if (method === 'POST' && m) {
    const lessonId = decodeURIComponent(m[1]);
    const lesson = store.getLesson(lessonId);
    if (lesson && lesson.sheet && lesson.sheet.path) {
      const p = path.join(UPLOAD_DIR, 'sheets', decodeURIComponent(path.basename(lesson.sheet.path)));
      try { fs.unlinkSync(p); } catch (e) {}
    }
    try { fs.rmSync(path.join(UPLOAD_DIR, 'homework', lessonId), { recursive: true, force: true }); } catch (e) {}
    store.deleteLesson(lessonId);
    return lib.redirect(res, `${A}?tab=lessons&notice=` + encodeURIComponent('تم حذف الدرس'));
  }

  // ---- courses ----
  if (method === 'GET' && pathname === '/admin/course/new') {
    return lib.html(
      res,
      views.layout({ admin: true,
        site,
        title: 'إضافة كورس',
        body: adminViews.courseForm({ site, course: null }),
      })
    );
  }

  m = pathname.match(/^\/admin\/course\/([^/]+)\/edit$/);
  if (method === 'GET' && m) {
    const course = store.getCourse(decodeURIComponent(m[1]));
    if (!course) return lib.redirect(res, `${A}?tab=courses`);
    return lib.html(
      res,
      views.layout({ admin: true,
        site,
        title: 'تعديل كورس',
        body: adminViews.courseForm({ site, course }),
      })
    );
  }

  if (method === 'POST' && pathname === '/admin/course') {
    const fields = lib.parseForm(await lib.readBody(req, 256 * 1024));
    if (!String(fields.title || '').trim()) return lib.redirect(res, `${A}/course/new`);
    store.saveCourse({
      id: store.id('co'),
      title: String(fields.title).trim(),
      yearId: fields.yearId || (site.years[0] || {}).id,
      subject: String(fields.subject || '').trim(),
      description: String(fields.description || '').trim(),
      price: Math.max(0, Number(fields.price) || 0),
      order: Number(fields.order) || store.listCourses().length + 1,
      gate: {
        enabled: fields.gateEnabled === '1',
        passScore: Math.min(100, Math.max(0, Number(fields.passScore) || 60)),
        requireHomework: fields.requireHomework === '1',
      },
      createdAt: store.nowISO(),
    });
    return lib.redirect(res, `${A}?tab=courses&notice=` + encodeURIComponent('تم إضافة الكورس ✓'));
  }

  m = pathname.match(/^\/admin\/course\/([^/]+)$/);
  if (method === 'POST' && m) {
    const courseId = decodeURIComponent(m[1]);
    const existing = store.getCourse(courseId);
    if (!existing) return lib.redirect(res, `${A}?tab=courses`);
    const fields = lib.parseForm(await lib.readBody(req, 256 * 1024));
    store.saveCourse(
      Object.assign({}, existing, {
        title: String(fields.title || existing.title).trim(),
        yearId: fields.yearId || existing.yearId,
        subject: String(fields.subject || '').trim(),
        description: String(fields.description || '').trim(),
        price: Math.max(0, Number(fields.price) || 0),
        order: Number(fields.order) || existing.order,
        gate: {
          enabled: fields.gateEnabled === '1',
          passScore: Math.min(100, Math.max(0, Number(fields.passScore) || 60)),
          requireHomework: fields.requireHomework === '1',
        },
        updatedAt: store.nowISO(),
      })
    );
    return lib.redirect(res, `${A}?tab=courses&notice=` + encodeURIComponent('تم حفظ الكورس ✓'));
  }

  m = pathname.match(/^\/admin\/course\/([^/]+)\/delete$/);
  if (method === 'POST' && m) {
    store.deleteCourse(decodeURIComponent(m[1]));
    return lib.redirect(res, `${A}?tab=courses&notice=` + encodeURIComponent('تم حذف الكورس'));
  }

  // ---- students ----
  if (method === 'GET' && pathname === '/admin/student/new') {
    return renderStudentForm(res, site, {});
  }

  let sm = pathname.match(/^\/admin\/student\/([^/]+)$/);
  if (method === 'GET' && sm) {
    const student = store.getStudent(decodeURIComponent(sm[1]));
    if (!student) return lib.redirect(res, `${A}?tab=students`);
    const shown = tempPw.get(student.id) || '';
    tempPw.delete(student.id);
    return renderStudentForm(res, site, {
      student,
      notice: url.searchParams.get('notice') || '',
      tempPassword: shown,
    });
  }

  const courseList = (fields) => {
    const v = fields.courseIds;
    if (!v) return [];
    return (Array.isArray(v) ? v : [v]).filter(Boolean);
  };

  if (method === 'POST' && pathname === '/admin/student') {
    const fields = lib.parseForm(await lib.readBody(req, 256 * 1024));
    const name = String(fields.name || '').trim();
    const phone = studentAuth.normPhone(fields.phone);
    if (!name || !studentAuth.validPhone(phone)) {
      return renderStudentForm(res, site, {
        error: 'اكتب اسم الطالب ورقم موبايل صح (01xxxxxxxxx).',
        status: 400,
      });
    }
    const existing = store.findStudentByPhone(phone);
    if (existing.length) {
      return renderStudentForm(res, site, {
        error: 'في طالب مسجل بالرقم ده بالفعل (' + existing[0].name + '). افتحه وعدّل كورساته.',
        status: 409,
      });
    }
    const nid = nidPatch(fields, null);
    if (nid.error) return renderStudentForm(res, site, { error: nid.error, status: 400 });
    // The teacher made this account himself, so it counts as verified. The
    // student still has to claim it by signing up with this phone number.
    const student = store.saveStudent(
      Object.assign(
        {
          id: store.id('st'),
          name,
          phone,
          courseIds: courseList(fields),
          active: true,
          approved: true,
          approvedAt: store.nowISO(),
          passwordHash: null,
          forcePassword: false,
          sessionEpoch: 0,
          createdAt: store.nowISO(),
          signupAt: null,
          lastSignInAt: null,
          addedByTeacher: true,
        },
        nid
      )
    );
    return lib.redirect(
      res,
      `${A}/student/` +
        student.id +
        '?notice=' +
        encodeURIComponent('تم إضافة الطالب ✓ خليه يعمل حساب بنفس الرقم وبياخد الكورسات دي')
    );
  }

  if (method === 'POST' && sm) {
    const id = decodeURIComponent(sm[1]);
    const existing = store.getStudent(id);
    if (!existing) return lib.redirect(res, `${A}?tab=students`);
    const fields = lib.parseForm(await lib.readBody(req, 256 * 1024));
    const phone = studentAuth.normPhone(fields.phone) || existing.phone;
    const clash = store.findStudentByPhone(phone).filter((s) => s.id !== id);
    if (clash.length) {
      return renderStudentForm(res, site, {
        student: existing,
        error: 'الرقم ده مسجل لطالب تاني (' + clash[0].name + ').',
        status: 409,
      });
    }
    const nid = nidPatch(fields, id);
    if (nid.error) return renderStudentForm(res, site, { student: existing, error: nid.error, status: 400 });
    store.saveStudent(
      Object.assign({}, existing, nid, {
        name: String(fields.name || existing.name).trim(),
        phone,
        courseIds: courseList(fields),
      })
    );
    return lib.redirect(res, `${A}/student/` + id + '?notice=' + encodeURIComponent('تم حفظ بيانات الطالب ✓'));
  }

  // ---- approve a self-signup ----
  sm = pathname.match(/^\/admin\/student\/([^/]+)\/approve$/);
  if (method === 'POST' && sm) {
    const student = store.getStudent(decodeURIComponent(sm[1]));
    if (student) {
      studentAuth.approve(student);
      return lib.redirect(
        res,
        `${A}/student/` + student.id + '?notice=' + encodeURIComponent('تمت الموافقة ✓ افتح له الكورسات اللي مشترك فيها')
      );
    }
    return lib.redirect(res, `${A}?tab=students`);
  }

  // ---- a temporary password, for a student who forgot his ----
  sm = pathname.match(/^\/admin\/student\/([^/]+)\/temp-password$/);
  if (method === 'POST' && sm) {
    const student = store.getStudent(decodeURIComponent(sm[1]));
    if (student) {
      const out = studentAuth.setTempPassword(student);
      tempPw.set(student.id, out.password);
      return lib.redirect(
        res,
        `${A}/student/` + student.id + '?notice=' + encodeURIComponent('اتعمل باسورد مؤقت ✓ ابعته للطالب — الباسورد القديم وأي جلسة مفتوحة بقوا مش شغالين')
      );
    }
    return lib.redirect(res, `${A}?tab=students`);
  }

  // ---- issue an access code for one student ----
  sm = pathname.match(/^\/admin\/student\/([^/]+)\/codes$/);
  if (method === 'POST' && sm) {
    const student = store.getStudent(decodeURIComponent(sm[1]));
    if (!student) return lib.redirect(res, `${A}?tab=students`);
    const fields = lib.parseForm(await lib.readBody(req, 64 * 1024));
    const target = String(fields.target || '');
    const sep = target.indexOf(':');
    const scope = sep > 0 ? target.slice(0, sep) : '';
    const targetId = sep > 0 ? target.slice(sep + 1) : '';
    const out = studentAuth.issueCode({
      studentId: student.id,
      scope,
      targetId,
      days: Number(fields.days) || 0,
      note: fields.note,
    });
    if (out.error) {
      return lib.redirect(
        res,
        `${A}/student/` + student.id + '?notice=' + encodeURIComponent('اختار كورس أو درس الأول')
      );
    }
    return lib.redirect(
      res,
      `${A}/student/` +
        student.id +
        '?notice=' +
        encodeURIComponent('اتعمل الكود ' + out.grant.code + ' ✓ ابعته للطالب وهو بيكتبه على حسابه')
    );
  }

  // ---- revoke a code ----
  let cm = pathname.match(/^\/admin\/code\/([^/]+)\/revoke$/);
  if (method === 'POST' && cm) {
    const out = studentAuth.revokeCode(decodeURIComponent(cm[1]));
    return lib.redirect(
      res,
      `${A}?tab=students&notice=` +
        encodeURIComponent(out.error ? 'الكود مش موجود' : 'تم إلغاء الكود ✓ — الطالب مش هيشوف اللي كان مفتوح بيه')
    );
  }

  sm = pathname.match(/^\/admin\/student\/([^/]+)\/force-password$/);
  if (method === 'POST' && sm) {
    const student = store.getStudent(decodeURIComponent(sm[1]));
    if (student) {
      const saved = studentAuth.forceNewPassword(student);
      return lib.redirect(
        res,
        `${A}/student/` + saved.id + '?notice=' + encodeURIComponent('هيتطلب منه يعمل باسورد جديد أول ما يدخل — أي جلسة مفتوحة ليه اتقفلت.')
      );
    }
    return lib.redirect(res, `${A}?tab=students`);
  }

  sm = pathname.match(/^\/admin\/student\/([^/]+)\/block$/);
  if (method === 'POST' && sm) {
    const student = store.getStudent(decodeURIComponent(sm[1]));
    if (student) {
      store.saveStudent(Object.assign({}, student, { active: !student.active }));
      return lib.redirect(
        res,
        `${A}?tab=students&notice=` + encodeURIComponent(student.active ? 'تم إيقاف الطالب' : 'تم تفعيل الطالب')
      );
    }
    return lib.redirect(res, `${A}?tab=students`);
  }

  sm = pathname.match(/^\/admin\/student\/([^/]+)\/delete$/);
  if (method === 'POST' && sm) {
    store.deleteStudent(decodeURIComponent(sm[1]));
    return lib.redirect(res, `${A}?tab=students&notice=` + encodeURIComponent('تم حذف الطالب'));
  }

  // one click: create a student from a homework submission or an exam attempt
  let fm = pathname.match(/^\/admin\/student\/from-homework\/([^/]+)$/);
  if (method === 'POST' && fm) {
    const hw = store.getHomework(decodeURIComponent(fm[1]));
    if (!hw) return lib.redirect(res, `${A}?tab=homework`);
    const phone = studentAuth.normPhone(hw.phone);
    const existing = store.findStudentByPhone(phone);
    if (existing.length) {
      return lib.redirect(res, `${A}/student/` + existing[0].id + '?notice=' + encodeURIComponent('الطالب ده موجود بالفعل'));
    }
    const student = store.saveStudent({
      id: store.id('st'),
      name: hw.studentName,
      phone,
      nationalId: null,
      nationalIdMissing: true,
      courseIds: hw.courseId ? [hw.courseId] : [],
      active: true,
      approved: true,
      approvedAt: store.nowISO(),
      passwordHash: null,
      forcePassword: false,
      sessionEpoch: 0,
      createdAt: store.nowISO(),
      signupAt: null,
      lastSignInAt: null,
      fromHomework: hw.id,
    });
    return lib.redirect(
      res,
      `${A}/student/` + student.id + '?notice=' + encodeURIComponent('تم إضافة الطالب من الواجب ✓ خليه يعمل حساب بنفس رقمه')
    );
  }

  fm = pathname.match(/^\/admin\/student\/from-attempt\/([^/]+)$/);
  if (method === 'POST' && fm) {
    const attempt = store.getAttempt(decodeURIComponent(fm[1]));
    if (!attempt) return lib.redirect(res, `${A}?tab=students`);
    const phone = studentAuth.normPhone(attempt.phone);
    const existing = store.findStudentByPhone(phone);
    if (existing.length) {
      return lib.redirect(res, `${A}/student/` + existing[0].id + '?notice=' + encodeURIComponent('الطالب ده موجود بالفعل'));
    }
    const lesson = store.getLesson(attempt.lessonId);
    const student = store.saveStudent({
      id: store.id('st'),
      name: attempt.studentName,
      phone,
      nationalId: null,
      nationalIdMissing: true,
      courseIds: lesson ? [lesson.courseId] : [],
      active: true,
      approved: true,
      approvedAt: store.nowISO(),
      passwordHash: null,
      forcePassword: false,
      sessionEpoch: 0,
      createdAt: store.nowISO(),
      signupAt: null,
      lastSignInAt: null,
      fromAttempt: attempt.id,
    });
    return lib.redirect(
      res,
      `${A}/student/` + student.id + '?notice=' + encodeURIComponent('تم إضافة الطالب من الامتحان ✓ خليه يعمل حساب بنفس رقمه')
    );
  }

  // ---- homework inbox ----
  m = pathname.match(/^\/admin\/homework\/([^/]+)\/file$/);
  if (method === 'GET' && m) {
    const hw = store.getHomework(decodeURIComponent(m[1]));
    if (!hw) return lib.notFound(res, 'مش موجود');
    const p = path.normalize(path.join(UPLOAD_DIR, hw.storedPath));
    if (!p.startsWith(UPLOAD_DIR)) return lib.notFound(res, 'مش موجود');
    return lib.serveFile(res, p, { inline: hw.originalName, cache: 'private, max-age=0' });
  }

  m = pathname.match(/^\/admin\/homework\/([^/]+)\/status$/);
  if (method === 'POST' && m) {
    const fields = lib.parseForm(await lib.readBody(req, 8 * 1024));
    store.updateHomework(decodeURIComponent(m[1]), {
      status: fields.status === 'reviewed' ? 'reviewed' : 'new',
    });
    return lib.redirect(res, `${A}?tab=homework`);
  }

  m = pathname.match(/^\/admin\/homework\/([^/]+)\/delete$/);
  if (method === 'POST' && m) {
    const hw = store.deleteHomework(decodeURIComponent(m[1]));
    if (hw) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, hw.storedPath)); } catch (e) {}
    }
    return lib.redirect(res, `${A}?tab=homework&notice=` + encodeURIComponent('تم حذف التسليم'));
  }

  if (method === 'GET' && pathname === '/admin/homework.csv') {
    const rows = [
      ['الاسم', 'الموبايل', 'الدرس', 'الوقت', 'الملف', 'الحالة', 'لينك الملف'],
    ];
    for (const h of store.listHomework()) {
      const lesson = store.getLesson(h.lessonId);
      rows.push([
        h.studentName,
        h.phone,
        lesson ? lesson.title : '',
        h.submittedAt,
        h.originalName,
        h.status === 'reviewed' ? 'اتصحح' : 'جديد',
        `${A}/homework/` + h.id + '/file',
      ]);
    }
    const csv = rows
      .map((r) => r.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(','))
      .join('\r\n');
    return lib.send(res, 200, '\uFEFF' + csv, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="homework.csv"',
    });
  }

  // ---- manual payments: confirm / reject ----
  let pm = pathname.match(/^\/admin\/order\/([^/]+)\/confirm$/);
  if (method === 'POST' && pm) {
    const out = payments.confirmOrder(decodeURIComponent(pm[1]));
    if (out.error) return lib.redirect(res, `${A}?tab=orders&notice=` + encodeURIComponent('الطلب مش موجود'));
    const msg = out.student
      ? 'اتأكد ✓ الكورس اتفعّل على حساب ' + out.student.name + ' — بيدخل برقمه والباسورد بتاعه'
      : 'اتأكد ✓';
    return lib.redirect(res, `${A}?tab=orders&notice=` + encodeURIComponent(msg));
  }

  pm = pathname.match(/^\/admin\/order\/([^/]+)\/reject$/);
  if (method === 'POST' && pm) {
    const fields = lib.parseForm(await lib.readBody(req, 64 * 1024));
    payments.rejectOrder(decodeURIComponent(pm[1]), fields.reason);
    return lib.redirect(res, `${A}?tab=orders&notice=` + encodeURIComponent('الطلب اترفض'));
  }

  // ---- backup: everything as one zip, dated ----
  if (method === 'GET' && pathname === '/admin/export') {
    const stamp = new Date().toISOString().slice(0, 10);
    const entries = [];
    const lines = [
      'نسخة احتياطية من منصة ساينس جينيس',
      'اتعملت في: ' + new Date().toISOString(),
      '',
      'اللي جوه:',
      '  data/      ملفات البيانات (الطلاب، الدروس، الامتحانات، الواجبات، النتائج، الاشتراكات، الأكواد، الإعدادات)',
      '  uploads/   ملفات الواجبات اللي رفعها الطلبة',
      '',
      'إزاي ترجعها:',
      '  1) فك الضغط.',
      '  2) حط مجلد data مكان مجلد data في المشروع، ونفس الكلام لمجلد uploads.',
      '  3) شغّل السيرفر تاني.',
      '',
      'ملحوظة: فيديوهات الدروس والشيتات مش جوه النسخة دي لأنها مش بتتغير.',
    ];
    entries.push({ name: 'README.txt', data: Buffer.from(lines.join('\n'), 'utf8') });
    for (const name of ['site', 'courses', 'lessons', 'exams', 'homework', 'attempts', 'students', 'orders', 'codes']) {
      try {
        entries.push({ name: 'data/' + name + '.json', data: fs.readFileSync(path.join(store.DATA, name + '.json')) });
      } catch (e) {}
    }
    const walk = (dir, prefix) => {
      let list = [];
      try {
        list = fs.readdirSync(dir, { withFileTypes: true });
      } catch (e) {
        return;
      }
      for (const item of list) {
        const full = path.join(dir, item.name);
        if (item.isDirectory()) walk(full, prefix + item.name + '/');
        else {
          try {
            entries.push({ name: prefix + item.name, data: fs.readFileSync(full) });
          } catch (e) {}
        }
      }
    };
    walk(path.join(UPLOAD_DIR, 'homework'), 'uploads/homework/');
    const buf = lib.zipStore(entries);
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': buf.length,
      'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent('science-genius-backup-' + stamp + '.zip'),
      'Cache-Control': 'no-store',
    });
    res.end(buf);
    return;
  }

  // ---- settings ----
  if (method === 'POST' && pathname === '/admin/settings') {
    const fields = lib.parseForm(await lib.readBody(req, 256 * 1024));
    const next = JSON.parse(JSON.stringify(site));
    next.brand = Object.assign({}, next.brand, {
      name: String(fields.brandName || next.brand.name).trim(),
      latin: String(fields.brandLatin || '').trim(),
      headline: String(fields.brandHeadline || '').trim(),
      tagline: String(fields.brandTagline || '').trim(),
    });
    next.teacher = Object.assign({}, next.teacher, {
      name: String(fields.teacherName || '').trim(),
      bio: String(fields.teacherBio || '').trim(),
    });
    next.payments = Object.assign({}, next.payments, {
      vodafone: String(fields.payVodafone || '').trim(),
      instapay: String(fields.payInstapay || '').trim(),
      note: String(fields.payNote || '').trim(),
      publicEnabled: fields.payPublic === '1' || fields.payPublic === 'on',
    });
    next.contact = Object.assign({}, next.contact, {
      phone: String(fields.contactPhone || '').trim(),
      email: String(fields.contactEmail || '').trim(),
      city: String(fields.contactCity || '').trim(),
    });
    // years: parallel arrays, ids preserved for existing rows
    const ids = [].concat(fields.yearId || []);
    const names = [].concat(fields.yearName || []);
    const deletes = [].concat(fields.yearDelete || []);
    const years = [];
    names.forEach((name, i) => {
      const n = String(name || '').trim();
      if (!n) return;
      const id = ids[i] || 'y' + (i + 1) + '_' + Math.random().toString(36).slice(2, 6);
      if (ids[i] && deletes.includes(ids[i])) return;
      years.push({ id, name: n });
    });
    next.years = years.length ? years : next.years;
    if (String(fields.adminCode || '').trim().length >= 4) {
      next.adminCode = String(fields.adminCode).trim();
    }
    store.saveSite(next);
    const cookie = String(fields.adminCode || '').trim().length >= 4 ? authCookie(next) : undefined;
    return lib.redirect(
      res,
      `${A}?tab=settings&notice=` + encodeURIComponent('تم حفظ الإعدادات ✓'),
      cookie ? { 'Set-Cookie': cookie } : undefined
    );
  }

  return lib.redirect(res, `${A}`);
}

module.exports = { handle, adminCode, isAuthed };
