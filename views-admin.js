'use strict';
const A = require('./lib').adminBase(); // teacher panel base path (ADMIN_PATH)
// Teacher side pages.
const { esc, fmtSize, fmtDate, layout, statPill } = require('./views');
const studentsViews = require('./views-admin-students');

function loginPage({ site, error }) {
  return `<section class="wrap section narrow">
    <div class="card auth-card">
      <h1 class="page-title">لوحة المدرس</h1>
      <p class="page-sub">ادخل الكود بتاعك علشان تضيف دروس وتشوف الواجبات.</p>
      ${error ? `<div class="banner banner-err">${esc(error)}</div>` : ''}
      <form class="form" method="post" action="${A}/login">
        <div class="field">
          <label for="code">كود الدخول</label>
          <input id="code" name="code" type="password" required autocomplete="current-password" placeholder="••••••••">
        </div>
        <button class="btn btn-primary btn-block btn-lg" type="submit">دخول</button>
      </form>
    </div>
  </section>`;
}

function tabs(active, pendingOrders) {
  const items = [
    ['lessons', 'الدروس'],
    ['courses', 'الكورسات'],
    ['students', 'الطلاب'],
    ['homework', 'الواجبات'],
    ['orders', 'الاشتراكات'],
    ['settings', 'الإعدادات'],
  ];
  return `<div class="tabs">${items
    .map(([k, label]) => {
      const badge = k === 'orders' && pendingOrders ? `<span class="tab-badge">${esc(String(pendingOrders))}</span>` : '';
      return `<a class="tab${k === active ? ' is-active' : ''}" href="${A}?tab=${k}">${esc(label)}${badge}</a>`;
    })
    .join('')}</div>`;
}

// ---- manual payments ----
const METHOD_AR = { vodafone: 'فودافون كاش', instapay: 'إنستاباي' };

function orderCard(o) {
  const status =
    o.status === 'pending'
      ? '<span class="pill pill-warn">مستني التأكيد</span>'
      : o.status === 'confirmed'
        ? '<span class="pill pill-ok">اتأكد ✓</span>'
        : '<span class="pill pill-off">مرفوض</span>';
  const actions =
    o.status === 'pending'
      ? `<div class="pending-actions">
          <form method="post" action="${A}/order/${esc(o.id)}/confirm">
            <button class="btn btn-primary btn-mini" type="submit">أكّد ✓</button>
          </form>
          <form method="post" action="${A}/order/${esc(o.id)}/reject" class="reject-form">
            <input name="reason" placeholder="سبب الرفض (اختياري)" maxlength="200">
            <button class="btn btn-mini btn-mini-danger" type="submit">ارفض</button>
          </form>
        </div>`
      : o.status === 'confirmed'
        ? o.code
          ? `<div class="pending-result">الكود: <b class="code-badge">${esc(o.code)}</b></div>`
          : '<div class="pending-result muted">اتفعّل على حساب موجود</div>'
        : `<div class="pending-result muted">${esc(o.rejectReason || 'مرفوض')}</div>`;
  return `<div class="pending-card">
    <div class="pending-top">
      <span class="order-no-sm">SG-${esc(String(o.no))}</span>
      ${status}
    </div>
    <div class="pending-name">${esc(o.name)}</div>
    <div class="pending-meta"><span dir="ltr">${esc(o.phone)}</span> · ${esc(o.courseTitle || '')} · ${esc(METHOD_AR[o.method] || o.method)}</div>
    <div class="pending-ref">رقم العملية: <b dir="ltr">${esc(o.reference)}</b></div>
    ${o.note ? `<div class="pending-note">${esc(o.note)}</div>` : ''}
    <div class="pending-time">${esc(fmtDate(o.createdAt))}</div>
    ${actions}
  </div>`;
}

function ordersPanel({ orders }) {
  const list = orders || [];
  const pending = list.filter((o) => o.status === 'pending');
  const done = list.filter((o) => o.status !== 'pending').slice(0, 12);
  return `<div class="panel-head"><h2>الاشتراكات</h2><span class="pill">${esc(String(pending.length))} مستني</span></div>
    <p class="form-note">الطالب بيحوّل على المحفظة ويكتب رقم العملية. راجع التحويل، وبعدين أكّد — التأكيد هو اللي بيفتح الكورس وبيطلع الكود.</p>
    ${pending.length ? `<div class="pending-list">${pending.map(orderCard).join('')}</div>` : '<p class="muted">مفيش طلبات مستنية.</p>'}
    ${done.length ? `<h3 class="panel-sub">الطلبات اللي اتقررت</h3><div class="pending-list">${done.map(orderCard).join('')}</div>` : ''}`;
}

function examBuilder(exam) {
  const qs = exam && exam.questions ? exam.questions : [];
  const rows = qs
    .map(
      (q) => `<div class="q-row">
      <div class="q-row-head"><span class="q-row-n">سؤال</span><button type="button" class="btn-mini btn-mini-danger" data-remove-q>حذف</button></div>
      <textarea class="q-input" data-q-text rows="2" placeholder="نص السؤال">${esc(q.q)}</textarea>
      <div class="q-opts">
        ${[0, 1, 2, 3]
          .map(
            (i) =>
              `<input class="q-opt" data-q-opt="${i}" placeholder="الاختيار ${'أبجد'[i]}" value="${esc(q.options[i] || '')}">`
          )
          .join('')}
      </div>
      <div class="q-meta">
        <label>الإجابة الصح
          <select data-q-correct>
            ${[0, 1, 2, 3]
              .map((i) => `<option value="${i}"${q.correct === i ? ' selected' : ''}>${'أبجد'[i]}</option>`)
              .join('')}
          </select>
        </label>
        <input class="q-explain" data-q-explain placeholder="الشرح (بيظهر بعد التصحيح)" value="${esc(q.explain || '')}">
      </div>
    </div>`
    )
    .join('');
  return `<div class="exam-builder" data-exam-builder>
    <div class="builder-head"><span>أسئلة الامتحان</span><button type="button" class="btn-mini" data-add-q>+ ضيف سؤال</button></div>
    <div class="q-rows" data-q-rows>${rows}</div>
    <p class="form-note">اكتب سؤال، 4 اختيارات، اختار الإجابة الصح، واكتب شرح قصير يظهر للطالب بعد التصحيح.</p>
    <input type="hidden" name="examJson" data-exam-json value="">
  </div>`;
}

function lessonForm({ site, courses, lesson, exam, error }) {
  const isEdit = !!lesson;
  const l = lesson || {};
  const videoUrl = l.video && (l.video.url || l.video.src) ? l.video.url || l.video.src : '';
  const courseOpts = courses
    .map((c) => `<option value="${esc(c.id)}"${l.courseId === c.id ? ' selected' : ''}>${esc(c.title)}</option>`)
    .join('');
  return `<section class="wrap section admin-wrap">
    <div class="crumb"><a href="${A}">لوحة المدرس</a> <span>/</span> <span>${isEdit ? 'تعديل درس' : 'درس جديد'}</span></div>
    <h1 class="page-title">${isEdit ? 'تعديل الدرس' : 'إضافة درس جديد'}</h1>
    ${error ? `<div class="banner banner-err">${esc(error)}</div>` : ''}
    <form class="form card admin-form" method="post" enctype="multipart/form-data" action="${isEdit ? `${A}/lesson/` + esc(l.id) : `${A}/lesson`}">
      <div class="grid-2">
        <div class="field">
          <label for="courseId">الكورس</label>
          <select id="courseId" name="courseId" required>${courseOpts}</select>
        </div>
        <div class="field">
          <label for="order">ترتيب الدرس</label>
          <input id="order" name="order" type="number" min="1" value="${esc(l.order || 1)}">
        </div>
      </div>
      <div class="field">
        <label for="title">عنوان الدرس</label>
        <input id="title" name="title" type="text" required maxlength="140" value="${esc(l.title || '')}" placeholder="مثال: أنواع التفاعلات الكيميائية">
      </div>
      <div class="field">
        <label for="description">وصف قصير</label>
        <textarea id="description" name="description" rows="2" maxlength="300" placeholder="سطرين عن الدرس">${esc(l.description || '')}</textarea>
      </div>
      <div class="field">
        <label for="videoUrl">لينك الفيديو (يوتيوب أو ملف mp4)</label>
        <input id="videoUrl" name="videoUrl" type="url" value="${esc(videoUrl)}" placeholder="https://www.youtube.com/watch?v=...">
        <span class="hint">الصق لينك يوتيوب عادي، أو لينك ملف فيديو.</span>
      </div>
      <div class="field">
        <label for="audio">الشرح بالصوت (mp3 / m4a)</label>
        <input id="audio" name="audio" type="file" accept="audio/*">
        <span class="hint">${l.audio ? 'الصوت الحالي: ' + esc(l.audio.name) + ' — لو رفعت ملف جديد هيتغير.' : 'ارفع تسجيل الدرس بصوتك.'}</span>
      </div>
      <div class="field">
        <label for="sheet">شيت الدرس (PDF)</label>
        <input id="sheet" name="sheet" type="file" accept="application/pdf">
        <span class="hint">${l.sheet ? 'الشيت الحالي: ' + esc(l.sheet.name) + ' — لو رفعت ملف جديد هيتغير.' : 'ارفع ملف PDF.'}</span>
      </div>
      ${examBuilder(exam)}
      <div class="form-actions">
        <button class="btn btn-primary btn-lg" type="submit">${isEdit ? 'احفظ التعديلات' : 'أضف الدرس'}</button>
        <a class="btn btn-ghost" href="${A}?tab=lessons">إلغاء</a>
      </div>
    </form>
  </section>`;
}

function adminPage({ site, tab, courses, lessons, homework, attempts, students, orders, codes, stats, notice }) {
  const lessonRows = lessons
    .map((l) => {
      const course = courses.find((c) => c.id === l.courseId);
      return `<tr>
        <td>${esc(l.title)}</td>
        <td class="muted">${esc(course ? course.title : '—')}</td>
        <td class="num">${esc(l.order || 1)}</td>
        <td>${l.sheet ? 'PDF' : '<span class="muted">—</span>'}</td>
        <td>${l.hasExam ? esc(l.examCount) + ' سؤال' : '<span class="muted">—</span>'}</td>
        <td class="actions">
          <a class="btn-mini" href="${A}/lesson/${esc(l.id)}/edit">تعديل</a>
          <form method="post" action="${A}/lesson/${esc(l.id)}/delete" onsubmit="return confirm('تحذف الدرس؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
        </td>
      </tr>`;
    })
    .join('');

  const courseRows = courses
    .map((c) => {
      const n = lessons.filter((l) => l.courseId === c.id).length;
      const year = (site.years || []).find((y) => y.id === c.yearId);
      return `<tr>
        <td>${esc(c.title)}</td>
        <td class="muted">${esc(year ? year.name : '—')}</td>
        <td class="num">${n}</td>
        <td class="actions">
          <a class="btn-mini" href="${A}/course/${esc(c.id)}/edit">تعديل</a>
          <form method="post" action="${A}/course/${esc(c.id)}/delete" onsubmit="return confirm('تحذف الكورس ودروسه؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
        </td>
      </tr>`;
    })
    .join('');

  const hwRows = homework
    .map((h) => {
      const lesson = lessons.find((l) => l.id === h.lessonId);
      return `<tr>
        <td><strong>${esc(h.studentName)}</strong><br><span class="muted" dir="ltr">${esc(h.phone)}</span></td>
        <td class="muted">${esc(lesson ? lesson.title : '—')}</td>
        <td class="muted">${esc(fmtDate(h.submittedAt))}</td>
        <td><a class="btn-mini" href="${A}/homework/${esc(h.id)}/file" target="_blank" rel="noopener">افتح الملف</a></td>
        <td>${h.status === 'reviewed' ? '<span class="pill pill-ok">اتصحح</span>' : '<span class="pill">جديد</span>'}${(students || []).some((s) => s.id === h.studentId || s.phone === h.phone) ? '' : `<form method="post" action="${A}/student/from-homework/${esc(h.id)}" style="margin-top:6px"><button class="btn-mini" type="submit">أضفه كطالب</button></form>`}</td>
        <td class="actions">
          <form method="post" action="${A}/homework/${esc(h.id)}/status"><input type="hidden" name="status" value="${h.status === 'reviewed' ? 'new' : 'reviewed'}"><button class="btn-mini" type="submit">${h.status === 'reviewed' ? 'رجّعه جديد' : 'علّمه تصحح'}</button></form>
          <form method="post" action="${A}/homework/${esc(h.id)}/delete" onsubmit="return confirm('تحذف التسليم؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
        </td>
      </tr>`;
    })
    .join('');

  const lessonCards = lessons
    .map((l) => {
      const course = courses.find((c) => c.id === l.courseId);
      return `<div class="m-card">
        <div class="m-card-top"><span class="m-card-title">${esc(l.title)}</span><span class="chip">درس ${esc(l.order || 1)}</span></div>
        <div class="m-card-meta"><span>${esc(course ? course.title : '—')}</span><span>${l.sheet ? 'شيت PDF' : 'مفيش شيت'}</span><span>${l.hasExam ? esc(l.examCount) + ' سؤال' : 'مفيش امتحان'}</span></div>
        <div class="m-card-actions">
          <a class="btn-mini" href="${A}/lesson/${esc(l.id)}/edit">تعديل</a>
          <form method="post" action="${A}/lesson/${esc(l.id)}/delete" onsubmit="return confirm('تحذف الدرس؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
        </div>
      </div>`;
    })
    .join('');

  const hwCards = homework
    .map((h) => {
      const lesson = lessons.find((l) => l.id === h.lessonId);
      return `<div class="m-card">
        <div class="m-card-top"><span class="m-card-title">${esc(h.studentName)}</span>${h.status === 'reviewed' ? '<span class="pill pill-ok">اتصحح</span>' : '<span class="pill">جديد</span>'}</div>
        <div class="m-card-meta"><span dir="ltr">${esc(h.phone)}</span><span>${esc(lesson ? lesson.title : '—')}</span><span>${esc(fmtDate(h.submittedAt))}</span></div>
        <div class="m-card-actions">
          <a class="btn-mini" href="${A}/homework/${esc(h.id)}/file" target="_blank" rel="noopener">افتح الملف</a>
          <form method="post" action="${A}/homework/${esc(h.id)}/status"><input type="hidden" name="status" value="${h.status === 'reviewed' ? 'new' : 'reviewed'}"><button class="btn-mini" type="submit">${h.status === 'reviewed' ? 'رجّعه جديد' : 'علّمه تصحح'}</button></form>
          <form method="post" action="${A}/homework/${esc(h.id)}/delete" onsubmit="return confirm('تحذف التسليم؟')"><button class="btn-mini btn-mini-danger" type="submit">حذف</button></form>
          ${(students || []).some((s) => s.id === h.studentId || s.phone === h.phone) ? '' : `<form method="post" action="${A}/student/from-homework/${esc(h.id)}"><button class="btn-mini" type="submit">أضفه كطالب</button></form>`}
        </div>
      </div>`;
    })
    .join('');

  const yearRows = (site.years || [])
    .map(
      (y) => `<div class="year-row">
        <input type="hidden" name="yearId" value="${esc(y.id)}">
        <input name="yearName" type="text" value="${esc(y.name)}" placeholder="اسم السنة الدراسية">
        <label class="year-del"><input type="checkbox" name="yearDelete" value="${esc(y.id)}"> حذف</label>
      </div>`
    )
    .join('');

  const bodies = {
    lessons: `<div class="panel-head"><h2>الدروس</h2><a class="btn btn-primary" href="${A}/lesson/new">+ ضيف درس</a></div>
      <div class="mobile-list">${lessonCards || '<p class="muted">مفيش دروس لسه.</p>'}</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>الدرس</th><th>الكورس</th><th>الترتيب</th><th>الشيت</th><th>الامتحان</th><th></th></tr></thead><tbody>${lessonRows || '<tr><td colspan="6" class="muted">مفيش دروس لسه.</td></tr>'}</tbody></table></div>`,
    courses: `<div class="panel-head"><h2>الكورسات</h2><a class="btn btn-primary" href="${A}/course/new">+ ضيف كورس</a></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>الكورس</th><th>السنة</th><th>الدروس</th><th></th></tr></thead><tbody>${courseRows || '<tr><td colspan="4" class="muted">مفيش كورسات لسه.</td></tr>'}</tbody></table></div>`,
    students: studentsViews.studentsPanel({ site, students: students || [], courses, attempts: attempts || [], lessons, codes: codes || [] }),
    homework: `<div class="panel-head"><h2>الواجبات المسلّمة</h2><a class="btn btn-ghost" href="${A}/homework.csv">حمّل CSV</a></div>
      <div class="mobile-list">${hwCards || '<p class="muted">مفيش تسليمات لسه.</p>'}</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>الطالب</th><th>الدرس</th><th>الوقت</th><th>الملف</th><th>الحالة</th><th></th></tr></thead><tbody>${hwRows || '<tr><td colspan="6" class="muted">مفيش تسليمات لسه.</td></tr>'}</tbody></table></div>`,
    orders: ordersPanel({ orders }),
    settings: `<div class="panel-head"><h2>إعدادات المنصة</h2></div>
      <form class="form" method="post" action="${A}/settings">
        <div class="grid-2">
          <div class="field"><label for="s-name">اسم المنصة</label><input id="s-name" name="brandName" type="text" value="${esc(site.brand.name)}" required></div>
          <div class="field"><label for="s-latin">الاسم بالإنجليزي</label><input id="s-latin" name="brandLatin" type="text" value="${esc(site.brand.latin || '')}"></div>
        </div>
        <div class="field"><label for="s-head">العنوان الرئيسي في الصفحة الأولى</label><input id="s-head" name="brandHeadline" type="text" value="${esc(site.brand.headline || '')}"></div>
        <div class="field"><label for="s-tag">الجملة التعريفية</label><input id="s-tag" name="brandTagline" type="text" value="${esc(site.brand.tagline || '')}"></div>
        <div class="grid-2">
          <div class="field"><label for="s-tname">اسم المدرس</label><input id="s-tname" name="teacherName" type="text" value="${esc(site.teacher.name || '')}"></div>
          <div class="field"><label for="s-city">المدينة</label><input id="s-city" name="contactCity" type="text" value="${esc(site.contact.city || '')}"></div>
        </div>
        <div class="field"><label for="s-bio">نبذة عن المدرس</label><textarea id="s-bio" name="teacherBio" rows="2">${esc(site.teacher.bio || '')}</textarea></div>
        <div class="grid-2">
          <div class="field"><label for="s-phone">رقم للتواصل (بيظهر في الفوتر)</label><input id="s-phone" name="contactPhone" type="text" value="${esc(site.contact.phone || '')}" dir="ltr"></div>
          <div class="field"><label for="s-mail">إيميل للتواصل</label><input id="s-mail" name="contactEmail" type="email" value="${esc(site.contact.email || '')}" dir="ltr"></div>
        </div>
        <div class="field"><label>السنوات الدراسية</label><div class="years-edit">${yearRows}</div><span class="hint">لو ضفت سنة جديدة اكتب الاسم في السطر الفاضي.</span>
          <div class="year-row"><input name="yearName" type="text" placeholder="سنة جديدة (مثال: الصف الثاني الثانوي)"></div>
        </div>
        <div class="pay-settings">
          <div class="field"><label for="s-vodafone">رقم فودافون كاش (بيظهر في صفحة الاشتراك)</label>
            <input id="s-vodafone" name="payVodafone" type="text" dir="ltr" value="${esc((site.payments || {}).vodafone || '')}" placeholder="01xxxxxxxxx"></div>
          <div class="field"><label for="s-instapay">عنوان إنستاباي</label>
            <input id="s-instapay" name="payInstapay" type="text" dir="ltr" value="${esc((site.payments || {}).instapay || '')}" placeholder="name@instapay"></div>
          <div class="field"><label for="s-paynote">ملاحظة تظهر للي بيدفع (اختياري)</label>
            <input id="s-paynote" name="payNote" type="text" value="${esc((site.payments || {}).note || '')}" placeholder="مثال: اكتب اسمك في خانة الملاحظة"></div>
          <label class="check-line">
            <input type="checkbox" name="payPublic" value="1"${
              (site.payments || {}).publicEnabled === true ? ' checked' : ''
            }>
            <span>افتح صفحة الاشتراك للطلاب (مقفولة دلوقتي)</span>
          </label>
          <p class="hint">وهي مقفولة، مفيش أي لينك للاشتراك في صفحات الطالب، واللي يفتح /subscribe بيلاقي إن الاشتراك مقفول. طلبات الاشتراك القديمة بتفضل في تبويب «الاشتراكات» وبتتقبل عادي. لو سيبت بيانات الدفع فاضية، الصفحة هتقول «لسه متظبطش» ومش هتقبل طلبات دفع.</p>
        </div>
        <div class="field"><label for="s-code">كود دخول لوحة المدرس (اتركه فاضي لو مش عايز تغييره)</label><input id="s-code" name="adminCode" type="password" autocomplete="new-password" placeholder="••••••"></div>
        <div class="form-actions"><button class="btn btn-primary btn-lg" type="submit">احفظ الإعدادات</button></div>
      </form>`,
  };

  return `<section class="wrap section admin-wrap">
    <div class="panel-head">
      <h1 class="page-title">لوحة المدرس</h1>
      <div class="head-tools">
        <a class="btn btn-ghost" href="${A}/export">نسخة احتياطية ⤓</a>
        <form method="post" action="${A}/logout"><button class="btn btn-ghost" type="submit">خروج</button></form>
      </div>
    </div>
    ${notice ? `<div class="banner banner-ok">${esc(notice)}</div>` : ''}
    <div class="admin-stats">
      ${statPill(stats.courses, 'كورس')}
      ${statPill(stats.lessons, 'درس')}
      ${statPill(stats.homework, 'واجب مسلّم')}
      ${statPill(stats.attempts, 'امتحان متسلّم')}
    </div>
    ${tabs(tab, stats.pendingOrders)}
    <div class="panel">${bodies[tab] || bodies.lessons}</div>
  </section>`;
}

function courseForm({ site, course, error }) {
  const c = course || {};
  const g = c.gate || {};
  const years = (site.years || [])
    .map((y) => `<option value="${esc(y.id)}"${c.yearId === y.id ? ' selected' : ''}>${esc(y.name)}</option>`)
    .join('');
  const isEdit = !!course;
  return `<section class="wrap section admin-wrap">
    <div class="crumb"><a href="${A}?tab=courses">الكورسات</a> <span>/</span> <span>${isEdit ? 'تعديل كورس' : 'كورس جديد'}</span></div>
    <h1 class="page-title">${isEdit ? 'تعديل الكورس' : 'إضافة كورس'}</h1>
    ${error ? `<div class="banner banner-err">${esc(error)}</div>` : ''}
    <form class="form card admin-form" method="post" action="${isEdit ? `${A}/course/` + esc(c.id) : `${A}/course`}">
      <div class="field"><label for="c-title">اسم الكورس</label><input id="c-title" name="title" required maxlength="140" value="${esc(c.title || '')}" placeholder="مثال: العلوم — الصف الثالث الإعدادي"></div>
      <div class="grid-2">
        <div class="field"><label for="c-year">السنة الدراسية</label><select id="c-year" name="yearId" required>${years}</select></div>
        <div class="field"><label for="c-subject">المادة</label><input id="c-subject" name="subject" value="${esc(c.subject || '')}" placeholder="علوم / كيمياء / إنجليزي"></div>
      </div>
      <div class="field"><label for="c-desc">وصف الكورس</label><textarea id="c-desc" name="description" rows="3">${esc(c.description || '')}</textarea></div>
      <div class="grid-2">
        <div class="field"><label for="c-price">سعر الكورس (جنيه)</label><input id="c-price" name="price" type="number" min="0" step="1" value="${esc(c.price || '')}" placeholder="مثال: 350"></div>
        <div class="field"><label for="c-order">الترتيب</label><input id="c-order" name="order" type="number" min="1" value="${esc(c.order || 1)}"></div>
      </div>
      <fieldset class="gate-box">
        <legend>قفل الدروس</legend>
        <p class="hint">لما يكون مفتوح، الدرس ما بيفتحش غير لما الطالب يخلّص اللى قبله.</p>
        <label class="check"><input type="checkbox" name="gateEnabled" value="1"${g.enabled !== false ? ' checked' : ''}> الدرس اللى بعده مقفول لحد ما يخلّص</label>
        <label class="check"><input type="checkbox" name="requireHomework" value="1"${g.requireHomework !== false ? ' checked' : ''}> لازم يسلّم الواجب</label>
        <div class="field"><label for="c-pass">أقل درجة فى الامتحان (%)</label><input id="c-pass" name="passScore" type="number" min="0" max="100" value="${esc(g.passScore != null ? g.passScore : 60)}"></div>
      </fieldset>
      <div class="form-actions"><button class="btn btn-primary btn-lg" type="submit">${isEdit ? 'احفظ' : 'أضف الكورس'}</button><a class="btn btn-ghost" href="${A}?tab=courses">إلغاء</a></div>
    </form>
  </section>`;
}

module.exports = { loginPage, adminPage, lessonForm, courseForm };
