'use strict';
// Shared layout + public pages: home, year, course.

const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fmtSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' بايت';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' ك.ب';
  return (bytes / (1024 * 1024)).toFixed(1) + ' م.ب';
};

const fmtDate = (iso) => {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Cairo',
    }).format(new Date(iso));
  } catch (e) {
    return iso;
  }
};

function layout({ site, title, body, active = '', bodyClass = '', student = null, admin = false }) {
  const b = site.brand || {};
  const contact = site.contact || {};
  const brandName = b.name || 'ساينس جينيس';
  const yearLinks = (site.years || [])
    .map((y) => `<a class="nav-link" href="/year/${esc(y.id)}">${esc(y.name)}</a>`)
    .join('');
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#061834">
<title>${esc(title ? title + ' — ' + brandName : brandName)}</title>
<link rel="icon" href="/assets/logo-64.png" type="image/png" sizes="64x64">
<link rel="apple-touch-icon" href="/assets/logo-180.png">
<link rel="stylesheet" href="/assets/style.css">
</head>
<body class="${esc(bodyClass)}">
<a class="skip" href="#main">تخطى إلى المحتوى</a>
<header class="site-head">
  <div class="wrap head-inner">
    <a class="brand" href="/">
      <img class="brand-mark" src="/assets/logo.png" alt="" width="40" height="40">
      <span class="brand-text">
        <span class="brand-name">${esc(brandName)}</span>
        <span class="brand-sub">${esc(b.latin || '')}</span>
      </span>
    </a>
    <nav class="nav" aria-label="التنقل">
      <a class="nav-link${active === 'home' ? ' is-active' : ''}" href="/">الرئيسية</a>
      ${yearLinks}
    </nav>
    ${admin
      ? ''
      : `<div class="head-actions">
      ${student
        ? `<span class="who" title="${esc(student.phone)}">${esc(student.name)}</span>
           <form method="post" action="/logout"><button class="who-out" type="submit">خروج</button></form>`
        : `<a class="login-link" href="/login">دخول الطالب</a>`}
    </div>`}
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="site-foot">
  <div class="wrap foot-inner">
    <div class="foot-brand">
      <img class="foot-mark" src="/assets/logo.png" alt="" width="36" height="36">
      <div>
        <div class="foot-name">${esc(brandName)}</div>
        <div class="foot-tag">${esc(b.tagline || '')}</div>
      </div>
    </div>
    <div class="foot-meta">
      ${contact.city ? `<span>${esc(contact.city)}</span>` : ''}
      ${contact.phone ? `<span>${esc(contact.phone)}</span>` : ''}
      ${contact.email ? `<span>${esc(contact.email)}</span>` : ''}
      ${
        site.payments && site.payments.publicEnabled === true
          ? '<a href="/subscribe" class="foot-link">اشترك في كورس</a>'
          : ''
      }
    </div>
  </div>
</footer>
<script src="/assets/app.js" defer></script>
</body>
</html>`;
}

function statPill(n, label) {
  return `<div class="stat"><div class="stat-n">${esc(n)}</div><div class="stat-l">${esc(label)}</div></div>`;
}

function courseCard(course, lessons, pct) {
  const count = lessons.length;
  const bar =
    pct == null
      ? ''
      : `<div class="cc-prog"><div class="cc-bar"><span style="width:${pct}%"></span></div><span class="cc-pct">${pct}%</span></div>`;
  return `<a class="course-card" href="/course/${esc(course.id)}">
    <div class="course-top">
      <span class="subject-badge">${esc(course.subject || 'كورس')}</span>
      <span class="year-badge">${esc(course.yearName || '')}</span>
    </div>
    <h3 class="course-title">${esc(course.title)}</h3>
    <p class="course-desc">${esc(course.description || '')}</p>
    ${bar}
    <div class="course-foot">
      <span class="course-count">${count} ${count === 1 ? 'درس' : 'دروس'}</span>
      <span class="course-go">افتح الكورس <span aria-hidden="true">←</span></span>
    </div>
  </a>`;
}

function homePage({ site, courses, lessonCounts, stats, student = null, progress = null }) {
  const b = site.brand || {};
  const t = site.teacher || {};
  const years = site.years || [];
  const yearCards = years
    .map((y) => {
      const n = courses.filter((c) => c.yearId === y.id).length;
      return `<a class="year-chip" href="/year/${esc(y.id)}">
        <span class="year-name">${esc(y.name)}</span>
        <span class="year-count">${n} ${n === 1 ? 'كورس' : 'كورسات'}</span>
      </a>`;
    })
    .join('');

  const perCourse = (progress && progress.perCourse) || {};
  const cards = courses
    .map((c) => courseCard(c, lessonCounts[c.id] || [], student && progress ? perCourse[c.id] || 0 : null))
    .join('');

  const progressBlock = student && progress
    ? `<section class="wrap section" id="progress">
    <div class="prog-card">
      <div class="prog-top">
        <div>
          <h2 class="prog-title">أهلاً ${esc((student.name || '').split(' ')[0])}</h2>
          <p class="prog-sub">${
            progress.done
              ? 'خلصت ' + progress.done + ' من ' + progress.total + ' خطوة'
              : 'لسه مبدأتش — ابدأ بأول درس'
          }</p>
        </div>
        <div class="prog-ring" style="--p:${progress.pct}"><span>${progress.pct}%</span></div>
      </div>
      <div class="prog-bar"><span style="width:${progress.pct}%"></span></div>
      ${
        progress.next
          ? `<a class="prog-next" href="/lesson/${esc(progress.next.lessonId)}">
              <span class="pn-kicker">كمّل من هنا</span>
              <strong>${esc(progress.next.lessonTitle)}</strong>
              <em>${esc(progress.next.courseTitle)}</em>
              <span class="pn-go" aria-hidden="true">←</span>
            </a>`
          : `<div class="prog-done">خلصت كل الدروس المتاحة لك 🎉</div>`
      }
      ${
        progress.last
          ? `<div class="prog-last"><span class="pl-k">آخر نتيجة</span><strong>${esc(
              progress.last.lessonTitle
            )}</strong><span class="pl-pct">${progress.last.percent}%</span></div>`
          : ''
      }
    </div>
  </section>`
    : '';

  return `<section class="hero">
    <div class="hero-glow" aria-hidden="true"></div>
    <div class="wrap hero-inner">
      <div class="hero-copy">
        <span class="hero-eyebrow">منصة ${esc(b.name || '')}</span>
        <h1 class="hero-title">${esc(b.headline || 'شرح مختلف.. تفهم بدل ما تحفظ')}</h1>
        <p class="hero-sub">${esc(b.tagline || '')}</p>
        <div class="hero-cta">
          ${student
            ? `<a class="btn btn-primary btn-lg" href="#courses">كمل من هنا</a>
               <a class="btn btn-ghost btn-lg" href="/code">عندي كود فتح</a>`
            : `<a class="btn btn-primary btn-lg" href="/signup">اعمل حسابك</a>
               <a class="btn btn-ghost btn-lg" href="/year/${esc(years[0] ? years[0].id : '')}">شوف الكورسات</a>`}
        </div>
        <div class="hero-stats">
          ${statPill(stats.courses, 'كورس')}
          ${statPill(stats.lessons, 'درس')}
          ${statPill(stats.exams, 'امتحان')}
        </div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="art-card art-1"><span class="art-eq">2Mg + O₂ → 2MgO</span><span class="art-tag">تفاعل اتحاد</span></div>
        <div class="art-card art-2"><span class="art-eq">P = F ÷ A</span><span class="art-tag">الضغط</span></div>
        <div class="art-card art-3"><span class="art-eq">فبرك · فرز · نفر</span><span class="art-tag">ذاكرة تصورية</span></div>
      </div>
    </div>
  </section>

  ${progressBlock}

  <section class="wrap section" id="years">
    <div class="section-head">
      <h2 class="section-title">السنوات الدراسية</h2>
      <p class="section-sub">اختار سنتك وابدأ من الكورس اللي يناسبك</p>
    </div>
    <div class="years-row">${yearCards}</div>
  </section>

  <section class="wrap section" id="courses">
    <div class="section-head">
      <h2 class="section-title">${student ? 'كورساتك' : 'الكورسات'}</h2>
      <p class="section-sub">${student
        ? 'دي الكورسات اللي المدرس فتحها لحسابك. الدروس والشيتات والامتحانات جواها.'
        : 'كل كورس فيه دروس مرتبة، وشيت لكل درس، وواجب، وامتحان بيتصحح لوحده'}</p>
    </div>
    <div class="course-grid">${cards || `<p class="empty">${student ? 'مفيش كورسات مفتوحة لحسابك لسه — كلّم المدرس.' : 'مفيش كورسات لسه.'}</p>`}</div>
  </section>

  ${student ? '' : `<section class="wrap section">
    <div class="section-head">
      <h2 class="section-title">المنصة بتشتغل إزاي؟</h2>
    </div>
    <div class="steps">
      <div class="step"><span class="step-n">1</span><h3>شوف الدرس</h3><p>افتح الدرس وشوف الفيديو بالترتيب مع باقي المنهج.</p></div>
      <div class="step"><span class="step-n">2</span><h3>حمّل الشيت وسلّم الواجب</h3><p>نزّل شيت الدرس PDF، حلّه، وصوّر ورقك وارفع الصورة من الموبايل.</p></div>
      <div class="step"><span class="step-n">3</span><h3>امتحن نفسك</h3><p>امتحان اختيار من متعدد بيتصحح في ثانية، وبعدها تشوف الإجابة الصح والشرح.</p></div>
    </div>
  </section>`}

  ${t.name ? `<section class="wrap section teacher-band">
    <div class="teacher-card">
      <div class="teacher-avatar">${esc(t.name.trim().charAt(0))}</div>
      <div>
        <div class="teacher-name">${esc(t.name)}</div>
        <p class="teacher-bio">${esc(t.bio || '')}</p>
      </div>
    </div>
  </section>` : ''}`;
}

function yearPage({ site, year, courses, lessonCounts }) {
  const cards = courses.map((c) => courseCard(c, lessonCounts[c.id] || [])).join('');
  return `<section class="page-head">
    <div class="wrap">
      <div class="crumb"><a href="/">الرئيسية</a> <span>/</span> <span>${esc(year.name)}</span></div>
      <h1 class="page-title">كورسات ${esc(year.name)}</h1>
      <p class="page-sub">اختار الكورس اللي محتاجه وابدأ أول درس.</p>
    </div>
  </section>
  <section class="wrap section">
    <div class="course-grid">${cards || '<p class="empty">مفيش كورسات في السنة دي لسه.</p>'}</div>
  </section>`;
}

function lessonPartRow({ href, icon, cls, title, muted, external }) {
  if (muted) {
    return `<li><span class="lp-row is-muted"><span class="lp-ico ${cls}">${icon}</span><span class="lp-title">${esc(
      title
    )}</span><span class="lp-soon">قريب</span></span></li>`;
  }
  return `<li><a class="lp-row" href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ''}>
    <span class="lp-ico ${cls}">${icon}</span><span class="lp-title">${esc(title)}</span>
    <span class="lp-go" aria-hidden="true">‹</span></a></li>`;
}

function coursePage({ site, course, year, lessons, examCount, locks = {} }) {
  const rows = lessons
    .map((l, i) => {
      const chips = [];
      if (l.audio) chips.push('صوت');
      if (l.video && l.video.type && l.video.type !== 'none') chips.push('فيديو');
      if (l.sheet) chips.push('شيت PDF');
      chips.push('واجب');
      if (l.hasExam) chips.push('امتحان');

      const parts = [
        lessonPartRow({ href: '/lesson/' + l.id + '#audio', icon: '♪', cls: 'ico-audio', title: 'الشرح بالصوت', muted: !l.audio }),
        lessonPartRow({
          href: '/lesson/' + l.id + '#video',
          icon: '▶',
          cls: 'ico-video',
          title: 'الأنيميشن والفيديو',
          muted: !(l.video && l.video.type && l.video.type !== 'none'),
        }),
        lessonPartRow({
          href: '/sheet/' + l.id + '/view',
          icon: 'PDF',
          cls: 'ico-pdf',
          title: 'الشيت والـ PDF',
          muted: !l.sheet,
          external: true,
        }),
        lessonPartRow({ href: '/lesson/' + l.id + '/exam', icon: '✎', cls: 'ico-exam', title: 'امتحان', muted: !l.hasExam }),
        lessonPartRow({ href: '/lesson/' + l.id + '/homework', icon: '⬆', cls: 'ico-hw', title: 'واجب تسلمه' }),
      ].join('');

      const lockedBy = locks[l.id];
      if (lockedBy) {
        return `<details class="lesson-acc is-locked">
        <summary class="lesson-row">
          <span class="lesson-num">${i + 1}</span>
          <span class="lesson-body">
            <span class="lesson-title">${esc(l.title)}</span>
            <span class="lesson-desc">مقفول لحد ما تخلّص «${esc(lockedBy)}»</span>
            <span class="lesson-chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</span>
          </span>
          <span class="lesson-lock" aria-hidden="true">🔒</span>
        </summary>
      </details>`;
      }
      return `<details class="lesson-acc">
        <summary class="lesson-row">
          <span class="lesson-num">${i + 1}</span>
          <span class="lesson-body">
            <span class="lesson-title">${esc(l.title)}</span>
            <span class="lesson-desc">${esc(l.description || '')}</span>
            <span class="lesson-chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</span>
          </span>
          <span class="lesson-toggle" aria-hidden="true">⌄</span>
        </summary>
        <ul class="lp-list">${parts}
          <li><a class="lp-open" href="/lesson/${esc(l.id)}">افتح الدرس كامل <span aria-hidden="true">←</span></a></li>
        </ul>
      </details>`;
    })
    .join('');

  return `<section class="page-head">
    <div class="wrap">
      <div class="crumb"><a href="/">الرئيسية</a> <span>/</span> <a href="/year/${esc(year ? year.id : '')}">${esc(year ? year.name : '')}</a> <span>/</span> <span>${esc(course.title)}</span></div>
      <span class="subject-badge">${esc(course.subject || 'كورس')}</span>
      <h1 class="page-title">${esc(course.title)}</h1>
      <p class="page-sub">${esc(course.description || '')}</p>
      <div class="head-stats">
        ${statPill(lessons.length, 'درس')}
        ${statPill(examCount, 'امتحان')}
      </div>
    </div>
  </section>
  <section class="wrap section">
    <div class="section-head"><h2 class="section-title">محتوى الكورس</h2><p class="section-sub">اضغط على الدرس تشوف أجزاءه</p></div>
    <div class="lesson-list">${rows || '<p class="empty">الكورس لسه فاضي — الدروس هتتضاف قريب.</p>'}</div>
  </section>`;
}

module.exports = { esc, fmtSize, fmtDate, layout, homePage, yearPage, coursePage, courseCard, statPill };
