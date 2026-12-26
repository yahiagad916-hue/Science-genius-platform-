'use strict';
const A = require('./lib').adminBase(); // teacher panel base path (ADMIN_PATH)
// Teacher side: students (identity, approval, courses, access codes) and exam
// attempts.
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
  if (!s.passwordHash) return '<span class="pill pill-warn">محتاج باسورد مؤقت</span>';
  if (s.forcePassword) return '<span class="pill pill-warn">مطلوب باسورد جديد</span>';
  return '<span class="pill pill-ok">عنده باسورد</span>';
}

function statePills(s) {
  const out = [];
  out.push(
    s.active ? '<span class="pill pill-ok">مفعّل</span>' : '<span class="pill pill-off">موقوف</span>'
  );
  if (s.approved === false) out.push('<span class="pill pill-warn">مستني موافقة</span>');
  return out.join(' ');
}

function ltr(v) {
  return '<span dir="ltr">' + esc(v) + '</span>';
}

function nidCell(s) {
  if (!s.nationalId) {
    return s.nationalIdMissing
      ? '<span class="pill pill-warn">معندوش رقم قومي</span>'
      : '<span class="muted">—</span>';
  }
  const bits = [];
  if (s.birthDate) bits.push(ltr(s.birthDate));
  if (s.governorate) bits.push(esc(s.governorate));
  return `<span dir="ltr" class="nid-mask">${esc(require('./student-auth').maskNid(s.nationalId))}</span>${
    bits.length ? `<br><span class="muted small">${bits.join(' · ')}</span>` : ''
  }`;
}

function studentActions(s) {
  return `<a class="btn-mini" href="${A}/student/${esc(s.id)}">تعديل</a>
    <form method="post" action="${A}/student/${esc(s.id)}/temp-password"><button class="btn-mini" type="submit">باسورد مؤقت</button></form>
    <form method="post" action="${A}/student/${esc(s.id)}/block"><button class="btn-mini" type="submit">${s.active ? 'إيقاف' : 'تفعيل'}</button></form>
    <form method="post" action="${A}/student/${esc(s.id)}/delete" onsubmit="return confirm('تحذف الطالب؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>`;
}

function codeStatusPill(g) {
  const st = require('./student-auth').codeStatus(g);
  if (st === 'active') return '<span class="pill pill-ok">شغّال</span>';
  if (st === 'issued') return '<span class="pill">لسه ما استخدمش</span>';
  if (st === 'expired') return '<span class="pill pill-off">انتهت مدته</span>';
  if (st === 'revoked') return '<span class="pill pill-off">ملغي</span>';
  return '<span class="pill">—</span>';
}

function codeRow(g, withStudent) {
  return `<tr>
    ${withStudent ? `<td><strong>${esc(g.studentName || '')}</strong><br><span class="muted" dir="ltr">${esc(g.phone || '')}</span></td>` : ''}
    <td><span class="code-badge" dir="ltr">${esc(g.code)}</span></td>
    <td class="muted">${esc(g.targetLabel || '')}</td>
    <td class="muted">${g.days ? esc(g.days) + ' يوم' : 'مفتوح'}</td>
    <td>${codeStatusPill(g)}</td>
    <td class="muted">${
      g.expiresAt && require('./student-auth').codeStatus(g) === 'active'
        ? 'لحد ' + esc(fmtDate(g.expiresAt))
        : esc(fmtDate(g.createdAt))
    }</td>
    <td class="actions">${
      require('./student-auth').codeStatus(g) === 'revoked'
        ? ''
        : `<form method="post" action="${A}/code/${esc(g.id)}/revoke" onsubmit="return confirm('تلغي الكود؟')"><button class="btn-mini btn-mini-danger" type="submit">إلغاء</button></form>`
    }</td>
  </tr>`;
}

function studentsPanel({ site, students, courses, attempts, lessons, codes }) {
  const allCodes = codes || [];
  const pending = students.filter((s) => s.approved === false);

  const pendingCards = pending
    .map(
      (s) => `<div class="m-card m-card-pending">
        <div class="m-card-top">
          <span class="m-card-title">${esc(s.name)}</span>
          <span class="pill pill-warn">مستني موافقة</span>
        </div>
        <div class="m-card-meta">
          <span dir="ltr">${esc(s.phone)}</span>
          <span>${s.nationalId ? 'قومي: ' + ltr(s.nationalId) : '<b>معندوش رقم قومي</b>'}</span>
          ${s.birthDate ? `<span>ميلاد ${ltr(s.birthDate)}${s.governorate ? ' · ' + esc(s.governorate) : ''}</span>` : ''}
          <span>سجل في ${esc(fmtDate(s.signupAt || s.createdAt))}</span>
        </div>
        <div class="m-card-actions">
          <form method="post" action="${A}/student/${esc(s.id)}/approve"><button class="btn-mini btn-mini-go" type="submit">موافقة ✓</button></form>
          <a class="btn-mini" href="${A}/student/${esc(s.id)}">راجع وافتح كورسات</a>
          <form method="post" action="${A}/student/${esc(s.id)}/delete" onsubmit="return confirm('تحذف الحساب؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
        </div>
      </div>`
    )
    .join('');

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
        <td>${nidCell(s)}</td>
        <td class="muted">${names.length ? esc(names.join(' · ')) : '<span class="pill">مفيش كورسات</span>'}</td>
        <td>${statePills(s)}</td>
        <td>${passwordPill(s)}</td>
        <td class="muted">${s.lastSignInAt ? esc(fmtDate(s.lastSignInAt)) : 'لسه مادخلش'}</td>
        <td class="actions">${studentActions(s)}</td>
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
          ${statePills(s)}
        </div>
        <div class="m-card-meta">
          <span dir="ltr">${esc(s.phone)}</span>
          <span>${s.nationalId ? 'قومي: ' + ltr(require('./student-auth').maskNid(s.nationalId)) : s.nationalIdMissing ? 'معندوش رقم قومي' : '—'}</span>
          <span>${names.length ? esc(names.join(' · ')) : 'مفيش كورسات'}</span>
          <span>${passwordPill(s).replace(/<[^>]+>/g, '')}</span>
          <span>${s.lastSignInAt ? 'آخر دخول ' + esc(fmtDate(s.lastSignInAt)) : 'لسه مادخلش'}</span>
        </div>
        <div class="m-card-actions">${studentActions(s)}</div>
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

  return `${
    pending.length
      ? `<div class="panel-head"><h2>طلبات تسجيل جديدة (${pending.length})</h2></div>
         <p class="muted small">دول عملوا حسابات بنفسهم. راجع الاسم والرقم القومي، وبعدين وافق وافتح لهم كورساتهم.</p>
         <div class="mobile-list">${pendingCards}</div>
         <div class="panel-sep"></div>`
      : ''
  }
    <div class="panel-head"><h2>الطلاب</h2><a class="btn btn-primary" href="${A}/student/new">+ ضيف طالب</a></div>
    <p class="muted small">كل طالب بيدخل برقم موبايله والباسورد اللي اختاره. الكورسات اللي بتفتحها له هي كل اللي بيشوفه. الكود مش بيدخّل حد — بيفتح درس أو كورس لمدة.</p>
    <div class="mobile-list">${cards || '<p class="muted">مفيش طلاب لسه — اضغط «ضيف طالب».</p>'}</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>الطالب</th><th>الرقم القومي</th><th>الكورسات</th><th>الحالة</th><th>الباسورد</th><th>آخر دخول</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">مفيش طلاب لسه.</td></tr>'}</tbody></table></div>

    <div class="panel-sep"></div>
    <div class="panel-head"><h2>أكواد الفتح</h2></div>
    <p class="muted small">الكود بيفتح للطالب درس واحد أو كورس لمدة أيام. بتعمله من صفحة الطالب. أي كود هنا تقدر تلغيه في أي وقت.</p>
    <div class="table-wrap"><table class="table"><thead><tr><th>الطالب</th><th>الكود</th><th>بيفتح</th><th>المدة</th><th>الحالة</th><th>اتعمل / بينتهي</th><th></th></tr></thead><tbody>${
      allCodes.map((g) => codeRow(g, true)).join('') ||
      '<tr><td colspan="7" class="muted">مفيش أكواد لسه.</td></tr>'
    }</tbody></table></div>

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

// ---------- one student ----------
function issueCodeForm({ courses, lessons, student, courseList, lessonList }) {
  const courseOpts = courses
    .map((c) => `<option value="course:${esc(c.id)}">كورس — ${esc(c.title)}</option>`)
    .join('');
  const lessonOpts = lessons
    .map((l) => {
      const c = courses.find((x) => x.id === l.courseId);
      return `<option value="lesson:${esc(l.id)}">درس — ${esc(l.title)}${c ? ' (' + esc(c.title) + ')' : ''}</option>`;
    })
    .join('');
  return `<form class="form card admin-form" method="post" action="${A}/student/${esc(student.id)}/codes">
    <div class="field">
      <label for="cd-target">الكود بيفتح إيه؟</label>
      <select id="cd-target" name="target" required>
        <optgroup label="كورس كامل">${courseOpts || '<option value="" disabled>مفيش كورسات</option>'}</optgroup>
        <optgroup label="درس واحد">${lessonOpts || '<option value="" disabled>مفيش دروس</option>'}</optgroup>
      </select>
    </div>
    <div class="grid-2">
      <div class="field">
        <label for="cd-days">المدة بالأيام</label>
        <input id="cd-days" name="days" type="number" min="0" max="365" value="7" dir="ltr">
        <span class="hint">٠ يعني مفتوح لحد ما تلغيه انت.</span>
      </div>
      <div class="field">
        <label for="cd-note">ملاحظة لنفسك</label>
        <input id="cd-note" name="note" type="text" maxlength="200" placeholder="مثال: تعويض درس فات">
      </div>
    </div>
    <div class="form-actions"><button class="btn btn-primary" type="submit">اعمل الكود</button></div>
  </form>`;
}

function studentForm({ site, student, courses, lessons, codes, error, notice, tempPassword }) {
  const s = student || {};
  const isEdit = !!student;
  const myCodes = (codes || []).filter((g) => g.studentId === s.id);
  const waDigits = String(s.phone || '').replace(/\D/g, '');
  return `<section class="wrap section admin-wrap">
    <div class="crumb"><a href="${A}?tab=students">الطلاب</a> <span>/</span> <span>${isEdit ? 'تعديل طالب' : 'طالب جديد'}</span></div>
    <h1 class="page-title">${isEdit ? 'بيانات الطالب' : 'إضافة طالب'}</h1>
    ${notice ? `<div class="banner banner-ok">${esc(notice)}</div>` : ''}
    ${error ? `<div class="banner banner-err">${esc(error)}</div>` : ''}

    ${
      tempPassword
        ? `<div class="banner banner-ok temp-pw-banner">
            <div class="temp-pw-k">باسورد مؤقت لـ ${esc(s.name)} — هيظهر مرة واحدة بس</div>
            <div class="temp-pw-v" dir="ltr">${esc(tempPassword)}</div>
            <div class="temp-pw-actions">
              <button type="button" class="btn-mini" data-copy="${esc(tempPassword)}">انسخ الباسورد</button>
              ${
                waDigits
                  ? `<a class="btn-mini" href="https://wa.me/${esc(waDigits)}" rel="noopener" target="_blank">افتح واتساب الطالب</a>`
                  : ''
              }
            </div>
            <p class="small muted">ابعتهوله، وهو بيدخل بيه مرة واحدة وهيتطلب منه يغيّر لباسورد بتاعه.</p>
          </div>`
        : ''
    }

    ${
      isEdit
        ? `<div class="state-strip">
            <div><span class="who-label">الحالة:</span> ${statePills(s)}</div>
            <div><span class="who-label">الباسورد:</span> ${passwordPill(s)}</div>
            ${
              s.lastSignInAt
                ? `<div><span class="who-label">آخر دخول:</span> ${esc(fmtDate(s.lastSignInAt))}</div>`
                : ''
            }
            <div class="state-actions">
              ${
                s.approved === false
                  ? `<form method="post" action="${A}/student/${esc(s.id)}/approve"><button class="btn-mini btn-mini-go" type="submit">موافقة على الحساب ✓</button></form>`
                  : ''
              }
              <form method="post" action="${A}/student/${esc(s.id)}/temp-password"><button class="btn-mini" type="submit">باسورد مؤقت</button></form>
              ${
                s.forcePassword
                  ? ''
                  : `<form method="post" action="${A}/student/${esc(s.id)}/force-password"><button class="btn-mini" type="submit">اطلب تغيير الباسورد</button></form>`
              }
              <form method="post" action="${A}/student/${esc(s.id)}/block"><button class="btn-mini" type="submit">${s.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button></form>
            </div>
          </div>`
        : ''
    }

    <form class="form card admin-form" method="post" action="${isEdit ? `${A}/student/` + esc(s.id) : `${A}/student`}">
      <div class="grid-2">
        <div class="field"><label for="st-name">اسم الطالب بالكامل</label><input id="st-name" name="name" type="text" required maxlength="80" value="${esc(s.name || '')}" placeholder="الاسم الأول واسم العيلة"></div>
        <div class="field"><label for="st-phone">رقم الموبايل</label><input id="st-phone" name="phone" type="tel" inputmode="tel" required maxlength="20" value="${esc(s.phone || '')}" placeholder="01xxxxxxxxx" dir="ltr"></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="st-nid">الرقم القومي</label><input id="st-nid" name="nationalId" type="text" inputmode="numeric" maxlength="14" value="${esc(s.nationalId || '')}" dir="ltr"></div>
        <div class="field"><label>من الرقم القومي</label>
          <div class="read-only">${
            s.nationalId
              ? `ميلاد ${ltr(s.birthDate || '—')}${s.governorate ? ' · ' + esc(s.governorate) : ''}${s.gender ? ' · ' + (s.gender === 'male' ? 'ولد' : 'بنت') : ''}`
              : s.nationalIdMissing
                ? 'الطالب قال إنه معندوش رقم قومي لسه'
                : 'لسه مفيش رقم قومي'
          }</div>
        </div>
      </div>
      <div class="field">
        <label>الكورسات المسموح له بيها</label>
        <div class="cbox-list">${courseBoxes(courses, s.courseIds) || '<span class="muted">مفيش كورسات لسه — ضيف كورس الأول.</span>'}</div>
        <span class="hint">الطالب مابيشوفش أي درس أو شيت أو امتحان بره الكورسات دي، إلا لو فتحت له كود.</span>
      </div>
      <div class="form-actions">
        <button class="btn btn-primary btn-lg" type="submit">${isEdit ? 'احفظ' : 'أضف الطالب'}</button>
        <a class="btn btn-ghost" href="${A}?tab=students">إلغاء</a>
      </div>
    </form>

    ${
      isEdit
        ? `<div class="panel-sep"></div>
    <div class="panel-head"><h2>أكواد الفتح</h2></div>
    <p class="muted small">الكود بيفتح للطالب ده بس، وبيتكتب مرة واحدة على حسابه. تقدر تلغيه في أي وقت.</p>
    ${issueCodeForm({ courses, lessons, student: s })}
    <div class="table-wrap"><table class="table"><thead><tr><th>الكود</th><th>بيفتح</th><th>المدة</th><th>الحالة</th><th>اتعمل / بينتهي</th><th></th></tr></thead><tbody>${
      myCodes.map((g) => codeRow(g, false)).join('') ||
      '<tr><td colspan="6" class="muted">مفيش أكواد للطالب ده.</td></tr>'
    }</tbody></table></div>`
        : ''
    }
  </section>`;
}

module.exports = { studentsPanel, studentForm };
