'use strict';
const A = require('./lib').adminBase(); // teacher panel base path (ADMIN_PATH)
// Teacher side: students (accounts, codes, access) and exam attempts.
const { esc, fmtDate } = require('./views');

function courseBoxes(courses, selected) {
  return courses
    .map(
      (c) => `<label class="cbox">
        <input type="checkbox" name="courseIds" value="${esc(c.id)}"${
        (selected || []).indexOf(c.id) !== -1 ? ' checked' : ''
      }>
        <span>${esc(c.title)}</span>
      </label>`
    )
    .join('');
}

function passwordPill(s) {
  if (!s.passwordHash) return '<span class="pill">مفيش باسورد</span>';
  if (s.forcePassword) return '<span class="pill pill-warn">مطلوب باسورد جديد</span>';
  return '<span class="pill pill-ok">عنده باسورد</span>';
}

function passwordActions(s) {
  if (!s.passwordHash) return '';
  return `<form method="post" action="${A}/student/${esc(s.id)}/reset-password"><button class="btn-mini" type="submit">باسورد جديد</button></form>
          ${s.forcePassword ? '' : `<form method="post" action="${A}/student/${esc(s.id)}/force-password"><button class="btn-mini" type="submit">اطلب تغيير الباسورد</button></form>`}`;
}

function studentsPanel({ site, students, courses, attempts, lessons }) {
  const rows = students
    .map((s) => {
      const names = (s.courseIds || [])
        .map((id) => {
          const c = courses.find((x) => x.id === id);
          return c ? c.title : null;
        })
        .filter(Boolean);
      return `<tr>
        <td><strong>${esc(s.name)}</strong><br><span class="muted" dir="ltr">${esc(s.phone)}</span></td>
        <td><span class="code-badge" dir="ltr">${esc(s.code)}</span></td>
        <td class="muted">${names.length ? esc(names.join(' · ')) : '<span class="pill">مفيش كورسات</span>'}</td>
        <td>${s.active ? '<span class="pill pill-ok">شغّال</span>' : '<span class="pill pill-off">موقوف</span>'}</td>
        <td>${passwordPill(s)}</td>
        <td class="muted">${s.lastSignInAt ? esc(fmtDate(s.lastSignInAt)) : 'لسه مادخلش'}</td>
        <td class="actions">
          <a class="btn-mini" href="${A}/student/${esc(s.id)}">تعديل</a>
          <form method="post" action="${A}/student/${esc(s.id)}/reset"><button class="btn-mini" type="submit">كود جديد</button></form>
          ${passwordActions(s)}
          <form method="post" action="${A}/student/${esc(s.id)}/block"><button class="btn-mini" type="submit">${s.active ? 'إيقاف' : 'تفعيل'}</button></form>
          <form method="post" action="${A}/student/${esc(s.id)}/delete" onsubmit="return confirm('تحذف الطالب؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
        </td>
      </tr>`;
    })
    .join('');

  const cards = students
    .map((s) => {
      const names = (s.courseIds || [])
        .map((id) => {
          const c = courses.find((x) => x.id === id);
          return c ? c.title : null;
        })
        .filter(Boolean);
      return `<div class="m-card">
        <div class="m-card-top">
          <span class="m-card-title">${esc(s.name)}</span>
          ${s.active ? '<span class="pill pill-ok">شغّال</span>' : '<span class="pill pill-off">موقوف</span>'}
        </div>
        <div class="m-card-meta"><span dir="ltr">${esc(s.phone)}</span><span>الكود: <b dir="ltr">${esc(s.code)}</b></span><span>${names.length ? esc(names.join(' · ')) : 'مفيش كورسات'}</span><span>${s.passwordHash ? (s.forcePassword ? 'مطلوب باسورد جديد' : 'عنده باسورد') : 'مفيش باسورد — بيدخل بالكود'}</span><span>${s.lastSignInAt ? 'آخر دخول ' + esc(fmtDate(s.lastSignInAt)) : 'لسه مادخلش'}</span></div>
        <div class="m-card-actions">
          <button type="button" class="btn-mini" data-copy="${esc(s.code)}">انسخ الكود</button>
          <a class="btn-mini" href="${A}/student/${esc(s.id)}">تعديل</a>
          <form method="post" action="${A}/student/${esc(s.id)}/reset"><button class="btn-mini" type="submit">كود جديد</button></form>
          ${passwordActions(s)}
          <form method="post" action="${A}/student/${esc(s.id)}/block"><button class="btn-mini" type="submit">${s.active ? 'إيقاف' : 'تفعيل'}</button></form>
          <form method="post" action="${A}/student/${esc(s.id)}/delete" onsubmit="return confirm('تحذف الطالب؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
        </div>
      </div>`;
    })
    .join('');

  const attemptRows = attempts
    .slice(0, 50)
    .map((a) => {
      const exam = lessons.find((l) => l.id === a.lessonId);
      const known = students.some((s) => s.id === a.studentId || s.phone === a.phone);
      return `<tr>
        <td><strong>${esc(a.studentName)}</strong><br><span class="muted" dir="ltr">${esc(a.phone)}</span></td>
        <td class="muted">${esc(exam ? exam.title : '—')}</td>
        <td class="num">${esc(a.score)}/${esc(a.total)} · ${esc(a.percent)}%</td>
        <td class="muted">${esc(fmtDate(a.submittedAt))}</td>
        <td>${known
          ? '<span class="pill pill-ok">عنده حساب</span>'
          : `<form method="post" action="${A}/student/from-attempt/${esc(a.id)}"><button class="btn-mini" type="submit">أضفه كطالب</button></form>`}</td>
      </tr>`;
    })
    .join('');

  return `<div class="panel-head"><h2>الطلاب</h2><a class="btn btn-primary" href="${A}/student/new">+ ضيف طالب</a></div>
    <p class="muted small">كل طالب ليه كود خاص بيه بيدخل بيه أول مرة ويختار باسورد، وبعد كده بيدخل برقم موبايله + الباسورد. مابيشوفش غير الكورسات اللي محددة له.</p>
    <div class="mobile-list">${cards || '<p class="muted">مفيش طلاب لسه — اضغط «ضيف طالب».</p>'}</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>الطالب</th><th>الكود</th><th>الكورسات</th><th>الحالة</th><th>الباسورد</th><th>آخر دخول</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">مفيش طلاب لسه.</td></tr>'}</tbody></table></div>

    <div class="panel-sep"></div>
    <div class="panel-head"><h2>الامتحانات المسلّمة</h2></div>
    <div class="mobile-list">${
      attempts
        .slice(0, 20)
        .map((a) => {
          const exam = lessons.find((l) => l.id === a.lessonId);
          const known = students.some((s) => s.id === a.studentId || s.phone === a.phone);
          return `<div class="m-card">
            <div class="m-card-top"><span class="m-card-title">${esc(a.studentName)}</span><span class="pill">${esc(a.score)}/${esc(a.total)}</span></div>
            <div class="m-card-meta"><span dir="ltr">${esc(a.phone)}</span><span>${esc(exam ? exam.title : '—')}</span><span>${esc(fmtDate(a.submittedAt))}</span></div>
            <div class="m-card-actions">${known ? '<span class="pill pill-ok">عنده حساب</span>' : `<form method="post" action="${A}/student/from-attempt/${esc(a.id)}"><button class="btn-mini" type="submit">أضفه كطالب</button></form>`}</div>
          </div>`;
        })
        .join('') || '<p class="muted">مفيش امتحانات متسلّمة لسه.</p>'
    }</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>الطالب</th><th>الامتحان</th><th>الدرجة</th><th>الوقت</th><th></th></tr></thead><tbody>${attemptRows || '<tr><td colspan="5" class="muted">مفيش امتحانات متسلّمة لسه.</td></tr>'}</tbody></table></div>`;
}

function studentForm({ site, student, courses, error, notice }) {
  const s = student || {};
  const isEdit = !!student;
  return `<section class="wrap section admin-wrap">
    <div class="crumb"><a href="${A}?tab=students">الطلاب</a> <span>/</span> <span>${isEdit ? 'تعديل طالب' : 'طالب جديد'}</span></div>
    <h1 class="page-title">${isEdit ? 'تعديل بيانات الطالب' : 'إضافة طالب'}</h1>
    ${notice ? `<div class="banner banner-ok">${esc(notice)}</div>` : ''}
    ${error ? `<div class="banner banner-err">${esc(error)}</div>` : ''}
    ${isEdit && s.code
      ? `<div class="banner banner-ok code-banner">كود الطالب: <b dir="ltr">${esc(s.code)}</b> — ابعتله الرقم ده مع رقم موبايله، وهو هيختار باسورد أول ما يدخل.</div>`
      : ''}
    ${isEdit
      ? `<p class="muted small">${s.passwordHash ? 'الطالب عمل باسورد' + (s.passwordSetAt ? ' في ' + esc(fmtDate(s.passwordSetAt)) : '') + (s.forcePassword ? ' — وهيتطلب منه يغيّره أول دخول.' : '.') : 'الطالب لسه مادخلش ولا عمل باسورد — بيدخل بالكود.'}</p>`
      : ''}
    <form class="form card admin-form" method="post" action="${isEdit ? `${A}/student/` + esc(s.id) : `${A}/student`}">
      <div class="grid-2">
        <div class="field"><label for="st-name">اسم الطالب</label><input id="st-name" name="name" type="text" required maxlength="80" value="${esc(s.name || '')}" placeholder="اسم الطالب الثلاثي"></div>
        <div class="field"><label for="st-phone">رقم الموبايل</label><input id="st-phone" name="phone" type="tel" inputmode="tel" required maxlength="20" value="${esc(s.phone || '')}" placeholder="01xxxxxxxxx" dir="ltr"></div>
      </div>
      <div class="field">
        <label>الكورسات المسموح له بيها</label>
        <div class="cbox-list">${courseBoxes(courses, s.courseIds) || '<span class="muted">مفيش كورسات لسه — ضيف كورس الأول.</span>'}</div>
        <span class="hint">الطالب مابيشوفش أي درس أو شيت أو امتحان بره الكورسات دي.</span>
      </div>
      <div class="form-actions">
        <button class="btn btn-primary btn-lg" type="submit">${isEdit ? 'احفظ' : 'أضف الطالب'}</button>
        <a class="btn btn-ghost" href="${A}?tab=students">إلغاء</a>
      </div>
    </form>
  </section>`;
}

module.exports = { studentsPanel, studentForm };
