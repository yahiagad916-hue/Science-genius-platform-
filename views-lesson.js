'use strict';
// Lesson, exam, result and error pages.
const { esc, fmtSize, layout, statPill } = require('./views');

function watermark(student) {
  if (!student) return '';
  const label = esc((student.name || '') + ' · ' + (student.phone || ''));
  const cells = Array.from({ length: 9 })
    .map(() => `<span>${label}</span>`)
    .join('');
  return `<div class="wm-layer" aria-hidden="true">${cells}</div>`;
}

function videoBlock(video, title, lessonId, student) {
  if (video && video.type === 'youtube' && video.embedId) {
    return `<div class="video-wrap"><iframe src="https://www.youtube-nocookie.com/embed/${esc(
      video.embedId
    )}" title="${esc(title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe>${watermark(
      student
    )}</div>`;
  }
  if (video && video.type === 'file' && video.src) {
    const cover = video.placeholder
      ? `<button type="button" class="video-cover" data-video-cover aria-label="تشغيل الفيديو">
          <span class="vc-play" aria-hidden="true">▶</span>
          <span class="vc-title">هنا هيظهر فيديو الدرس</span>
          <span class="vc-sub">الفيديو هيتضاف هنا قريب</span>
        </button>`
      : '';
    const src = lessonId ? '/media/' + encodeURIComponent(lessonId) : video.src;
    return `<div class="video-wrap${cover ? ' has-cover' : ''}"><video controls playsinline preload="metadata" src="${esc(
      src
    )}"></video>${cover}${watermark(student)}</div>`;
  }
  if (video && video.type === 'link' && video.url) {
    return `<div class="video-wrap video-empty">
      <div class="video-empty-in">
        <span class="ve-icon" aria-hidden="true">▶</span>
        <p>فيديو الدرس على لينك خارجي</p>
        <a class="btn btn-ghost" href="${esc(video.url)}" target="_blank" rel="noopener">افتح الفيديو</a>
      </div>
    </div>`;
  }
  return `<div class="video-wrap video-empty">
    <div class="video-empty-in">
      <span class="ve-icon" aria-hidden="true">▶</span>
      <p>فيديو الدرس هيتضاف هنا</p>
      <span class="ve-sub">المدرس بيرفع الفيديو من لوحة التحكم</span>
    </div>
  </div>`;
}

function contentRow({ href, icon, cls, title, sub, muted, external }) {
  const inner = `<span class="lc-ico ${cls}">${icon}</span>
        <span class="lc-main"><strong>${esc(title)}</strong><em dir="auto">${esc(sub)}</em></span>
        ${muted ? '<span class="lc-soon">قريب</span>' : '<span class="lc-go" aria-hidden="true">‹</span>'}`;
  if (muted) return `<li><span class="lc-row is-muted">${inner}</span></li>`;
  return `<li><a class="lc-row" href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ''}>${inner}</a></li>`;
}

function lessonPage({ site, lesson, course, year, exam, student }) {
  const hwCount = lesson.homeworkCount || 0;
  const hasVideo = !!(lesson.video && lesson.video.type && lesson.video.type !== 'none');

  const audioRow = contentRow({
    href: '#audio',
    icon: '♪',
    cls: 'ico-audio',
    title: 'الشرح بالصوت',
    sub: lesson.audio ? lesson.audio.name || 'تسجيل الدرس' : 'هيتضاف قريب',
    muted: !lesson.audio,
  });

  const videoRow = contentRow({
    href: '#video',
    icon: '▶',
    cls: 'ico-video',
    title: 'الأنيميشن والفيديو',
    sub: hasVideo ? 'فيديو الدرس' : 'هيتضاف قريب',
    muted: !hasVideo,
  });

  const sheetRow = contentRow({
    href: '/sheet/' + lesson.id + '/view',
    icon: 'PDF',
    cls: 'ico-pdf',
    title: 'الشيت والـ PDF',
    sub: lesson.sheet
      ? (lesson.sheet.name || 'ملخص الدرس') + (lesson.sheet.size ? ' · ' + fmtSize(lesson.sheet.size) : '')
      : 'هيتضاف قريب',
    muted: !lesson.sheet,
    external: true,
  });

  const examRow = contentRow({
    href: '/lesson/' + lesson.id + '/exam',
    icon: '✎',
    cls: 'ico-exam',
    title: 'امتحان',
    sub: exam ? exam.questions.length + ' أسئلة اختيار من متعدد' : 'هيتضاف قريب',
    muted: !exam,
  });

  const hwRow = contentRow({
    href: '/lesson/' + lesson.id + '/homework',
    icon: '⬆',
    cls: 'ico-hw',
    title: 'واجب تسلمه',
    sub: hwCount ? hwCount + ' تسليم' : 'ارفع صورة الحل أو ملف PDF',
  });

  return `<section class="wrap lesson-wrap">
    <div class="crumb"><a href="/">الرئيسية</a> <span>/</span> <a href="/course/${esc(course.id)}">${esc(course.title)}</a> <span>/</span> <span>${esc(lesson.title)}</span></div>

    <header class="lesson-head">
      <span class="subject-badge">${esc(course.subject || 'درس')}</span>
      <h1 class="lesson-h1">${esc(lesson.title)}</h1>
      ${lesson.description ? `<p class="lesson-lead">${esc(lesson.description)}</p>` : ''}
      <div class="lesson-meta">${year ? `<span class="chip">${esc(year.name)}</span>` : ''}<span class="chip">الدرس ${esc(
    lesson.order || 1
  )}</span></div>
    </header>

    <section class="lesson-content">
      <h2 class="lc-title">محتوى الدرس</h2>
      <ul class="lc-list">
        ${audioRow}
        ${videoRow}
        ${sheetRow}
        ${examRow}
        ${hwRow}
      </ul>
    </section>

    ${
      lesson.audio
        ? `<section class="lesson-sec" id="audio">
            <h2 class="lc-title">الشرح بالصوت</h2>
            <audio class="lesson-audio" controls preload="metadata" src="/audio/${esc(lesson.id)}"></audio>
          </section>`
        : ''
    }

    <section class="lesson-sec" id="video">
      <h2 class="lc-title">الأنيميشن والفيديو</h2>
      ${videoBlock(lesson.video, lesson.title, lesson.id, student)}
    </section>
  </section>`;
}

function lockedPage({ lesson, course, prev, reasons }) {
  const list = reasons.map((r) => `<li>${esc(r)}</li>`).join('');
  return `<section class="wrap lesson-wrap">
    <div class="crumb"><a href="/course/${esc(course.id)}">${esc(course.title)}</a> <span>/</span> <span>${esc(
    lesson.title
  )}</span></div>
    <div class="lock-card">
      <div class="lock-ico" aria-hidden="true">🔒</div>
      <h1 class="lock-title">الدرس ده مقفول لسه</h1>
      <p class="lock-sub">عشان يفتح، لازم تخلّص الدرس اللى قبله:</p>
      <ul class="lock-list">${list}</ul>
      <a class="btn btn-primary btn-lg" href="/lesson/${esc(prev.id)}">روح لدرس «${esc(prev.title)}»</a>
    </div>
  </section>`;
}

function sheetViewPage({ site, lesson, course, student }) {
  return `<section class="wrap lesson-wrap sheet-view">
    <div class="crumb"><a href="/course/${esc(course.id)}">${esc(course.title)}</a> <span>/</span> <a href="/lesson/${esc(
    lesson.id
  )}">${esc(lesson.title)}</a> <span>/</span> <span>الشيت</span></div>
    <div class="sheet-frame">
      <iframe src="/sheet/${esc(lesson.id)}?view=1" title="${esc(lesson.title)}"></iframe>
      ${watermark(student)}
    </div>
    <p class="form-note">الشيت متسجل باسم ${esc(student ? student.name : '')} — النسخة دي ليك لوحدك.</p>
  </section>`;
}

function homeworkPage({ site, lesson, course, student, banner }) {
  const hwCount = lesson.homeworkCount || 0;
  return `<section class="wrap lesson-wrap">
    <div class="crumb"><a href="/course/${esc(course.id)}">${esc(course.title)}</a> <span>/</span> <a href="/lesson/${esc(
    lesson.id
  )}">${esc(lesson.title)}</a> <span>/</span> <span>الواجب</span></div>

    ${banner || ''}

    <header class="lesson-head">
      <span class="subject-badge">واجب</span>
      <h1 class="lesson-h1">${esc(lesson.title)}</h1>
      <div class="lesson-meta"><span class="chip">${hwCount} تسليم</span></div>
    </header>

    <section class="card hw-card" id="homework">
      <div class="card-head">
        <h2>سلّم الواجب</h2>
        <span class="chip">${hwCount} تسليم</span>
      </div>
      <p class="card-text">${student ? 'ارفع صورة ورق الحل أو ملف PDF — بيتسجّل باسمك ورقمك لوحده، والمدرس بيشوفه.' : 'اكتب اسمك ورقمك، وصوّر ورق الحل أو ارفع PDF. المدرس بيشوف كل التسليمات.'}</p>
      <form class="form" method="post" action="/lesson/${esc(lesson.id)}/homework" enctype="multipart/form-data">
        ${student
          ? `<div class="who-box"><span class="who-label">بتسلّم باسم</span><strong>${esc(student.name)}</strong><span class="who-phone" dir="ltr">${esc(student.phone)}</span></div>`
          : `<div class="grid-2">
          <div class="field">
            <label for="hw-name">الاسم</label>
            <input id="hw-name" name="studentName" type="text" required maxlength="80" placeholder="اسمك الثلاثي" autocomplete="name">
          </div>
          <div class="field">
            <label for="hw-phone">رقم الموبايل</label>
            <input id="hw-phone" name="phone" type="tel" required inputmode="tel" minlength="8" maxlength="20" placeholder="01xxxxxxxxx" autocomplete="tel">
          </div>
        </div>`}
        <div class="field">
          <label for="hw-file">صورة الحل أو ملف PDF</label>
          <label class="file-drop" for="hw-file">
            <span class="file-drop-icon" aria-hidden="true">⬆</span>
            <span class="file-drop-text" data-file-label>اضغط لاختيار صورة أو PDF (حتى 15 م.ب)</span>
            <input id="hw-file" name="file" type="file" accept="image/*,application/pdf" required>
          </label>
        </div>
        <button class="btn btn-primary btn-block btn-lg" type="submit">سلّم الواجب</button>
        <p class="form-note">بياناتك بتوصل للمدرس بس، ومش بتظهر لأي طالب تاني.</p>
      </form>
    </section>
  </section>`;
}

function examPage({ site, lesson, exam, error, student }) {
  const qs = exam.questions
    .map((q, qi) => {
      const opts = q.options
        .map(
          (o, oi) => `<label class="opt">
            <input type="radio" name="q_${qi}" value="${oi}" required>
            <span class="opt-body"><span class="opt-key">${'أبجد'[oi] || oi + 1}</span><span class="opt-text">${esc(o)}</span></span>
          </label>`
        )
        .join('');
      return `<div class="exam-q">
        <div class="q-head"><span class="q-num">${qi + 1}</span><p class="q-text">${esc(q.q)}</p></div>
        <div class="opts">${opts}</div>
      </div>`;
    })
    .join('');

  return `<section class="wrap exam-wrap">
    <div class="crumb"><a href="/lesson/${esc(lesson.id)}">${esc(lesson.title)}</a> <span>/</span> <span>امتحان الدرس</span></div>
    <header class="exam-head">
      <h1 class="page-title">${esc(exam.title || 'امتحان الدرس')}</h1>
      <p class="page-sub">${exam.questions.length} أسئلة اختيار من متعدد · بيتصحح لوحده · بتشوف الإجابة الصح بعد التسليم</p>
    </header>
    ${error ? `<div class="banner banner-err">${esc(error)}</div>` : ''}
    <form method="post" action="/lesson/${esc(lesson.id)}/exam" id="exam-form">
      <div class="card student-card">
        ${student
          ? `<div class="who-box"><span class="who-label">الامتحان بيتسلّم باسم</span><strong>${esc(student.name)}</strong><span class="who-phone" dir="ltr">${esc(student.phone)}</span></div>`
          : `<div class="field">
          <label for="ex-name">الاسم</label>
          <input id="ex-name" name="studentName" type="text" required maxlength="80" placeholder="اسمك" autocomplete="name">
        </div>
        <div class="field">
          <label for="ex-phone">رقم الموبايل</label>
          <input id="ex-phone" name="phone" type="tel" required inputmode="tel" maxlength="20" placeholder="01xxxxxxxxx" autocomplete="tel">
        </div>`}
      </div>
      <div class="exam-body">${qs}</div>
      <div class="exam-submit">
        <button class="btn btn-primary btn-lg btn-block" type="submit">سلّم الامتحان</button>
        <p class="form-note" data-exam-progress>لسه م جاوبت على ولا سؤال</p>
      </div>
    </form>
  </section>`;
}

function resultPage({ site, lesson, exam, attempt }) {
  const pct = attempt.percent;
  const pass = pct >= (exam.passScore || 50);
  const review = exam.questions
    .map((q, i) => {
      const chosen = attempt.answers[i];
      const ok = chosen === q.correct;
      const opts = q.options
        .map((o, oi) => {
          const cls =
            oi === q.correct ? ' is-correct' : oi === chosen && !ok ? ' is-wrong' : '';
          const tag = oi === q.correct ? '<span class="opt-flag">الإجابة الصح</span>' : oi === chosen && !ok ? '<span class="opt-flag opt-flag-wrong">إجابتك</span>' : '';
          return `<div class="opt static${cls}"><span class="opt-body"><span class="opt-key">${'أبجد'[oi] || oi + 1}</span><span class="opt-text">${esc(o)}</span></span>${tag}</div>`;
        })
        .join('');
      return `<div class="review-item ${ok ? 'is-ok' : 'is-no'}">
        <div class="q-head"><span class="q-num">${i + 1}</span><p class="q-text">${esc(q.q)}</p><span class="q-mark">${ok ? '✓' : '✕'}</span></div>
        <div class="opts">${opts}</div>
        ${q.explain ? `<div class="explain"><strong>ليه؟</strong> ${esc(q.explain)}</div>` : ''}
      </div>`;
    })
    .join('');

  return `<section class="wrap result-wrap">
    <div class="result-hero ${pass ? 'is-pass' : 'is-fail'}">
      <div class="ring" style="--pct:${pct}">
        <div class="ring-in">
          <span class="ring-n">${pct}%</span>
          <span class="ring-l">${attempt.score} من ${attempt.total}</span>
        </div>
      </div>
      <div class="result-copy">
        <h1>${pass ? 'تمام، عدّيت الامتحان' : 'محتاج تراجع الدرس تاني'}</h1>
        <p>${esc(attempt.studentName)} · ${esc(exam.title || lesson.title)}</p>
        <div class="result-actions">
          <a class="btn btn-primary" href="/lesson/${esc(lesson.id)}">ارجع للدرس</a>
          <a class="btn btn-ghost" href="/lesson/${esc(lesson.id)}/exam">حاول تاني</a>
        </div>
      </div>
    </div>
    <div class="section-head"><h2 class="section-title">تصحيح الأسئلة</h2><p class="section-sub">كل سؤال بإجابتك والإجابة الصح والشرح</p></div>
    <div class="review">${review}</div>
  </section>`;
}

function messagePage({ site, title, text, cta, ctaHref, code }) {
  return `<section class="wrap section narrow">
    <div class="msg-card">
      <div class="msg-code">${esc(code || '؟')}</div>
      <h1 class="page-title">${esc(title)}</h1>
      <p class="page-sub">${esc(text)}</p>
      ${cta ? `<a class="btn btn-primary" href="${esc(ctaHref || '/')}">${esc(cta)}</a>` : ''}
    </div>
  </section>`;
}

module.exports = { lessonPage, lockedPage, homeworkPage, sheetViewPage, examPage, resultPage, messagePage, videoBlock };
