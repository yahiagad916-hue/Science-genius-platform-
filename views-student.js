'use strict';
// Student pages: sign up, sign in, waiting for approval, an access code, the
// first-time password, and the "not available" page.
const { esc, fmtDate } = require('./views');

const ERRORS = {
  name: 'اكتب اسمك بالكامل — الاسم الأول واسم العيلة على الأقل.',
  phone: 'رقم الموبايل مش صح — اكتبه زي 01012345678.',
  phoneTaken: 'الرقم ده عليه حساب بالفعل. ادخل بالباسورد بتاعك، ولو نسيته كلّم المدرس.',
  nidLength: 'الرقم القومي لازم يكون ١٤ رقم.',
  nidFormat: 'الرقم القومي مش مظبوط — راجع الأرقام.',
  nidTaken: 'الرقم القومي ده مسجل على حساب تاني. لو ده حسابك كلّم المدرس.',
  nidMismatch: 'الرقم القومي مش مطابق للبيانات اللي المدرس مسجلها لحسابك.',
  weak: 'الباسورد لازم ٦ حروف أو أرقام على الأقل.',
  mismatch: 'الباسوردين مش زي بعض.',
  trivial: 'الباسورد ده سهل جدًا — اختار حاجة تانية مش رقم موبايلك ولا 123456.',
  credentials: 'الرقم أو الباسورد مش صح.',
  phone: 'اكتب رقم الموبايل والباسورد.',
  blocked: 'الحساب ده موقوف. كلّم المدرس علشان يفعّله تاني.',
  throttled: 'محاولات دخول كتير. استنى ١٠ دقايق وجرب تاني.',
  code: 'الكود مش صح — راجع الحروف والأرقام.',
  notYours: 'الكود ده مش على حسابك. كل كود بيتعمل لطالب واحد بس.',
  used: 'الكود ده اتستخدم قبل كده.',
  revoked: 'الكود ده المدرس لغاه.',
  expired: 'الكود ده انتهت مدته.',
  session: 'لازم تسجل دخول الأول.',
};

function shell(inner) {
  return `<section class="wrap section narrow login-wrap">
    <div class="card login-card">
      <img class="login-mark" src="/assets/logo.png" alt="" width="72" height="72">
      ${inner}
    </div>
  </section>`;
}

function waLink(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 8 ? 'https://wa.me/' + digits : '';
}

// ---------- sign up ----------
function signupPage({ site, error, values, notice }) {
  const v = values || {};
  const wa = waLink(site.contact && site.contact.whatsapp);
  return shell(`
      <h1 class="page-title">اعمل حسابك</h1>
      <p class="page-sub">حساب واحد باسمك، بتدخل بيه كل مرة. المدرس بيراجع بياناتك ويفتح لك كورساتك.</p>
      ${notice ? `<div class="banner banner-ok">${esc(notice)}</div>` : ''}
      ${error ? `<div class="banner banner-err">${esc(ERRORS[error] || ERRORS.credentials)}</div>` : ''}
      <form class="form" method="post" action="/signup">
        <div class="field">
          <label for="su-name">الاسم بالكامل</label>
          <input id="su-name" name="name" type="text" required maxlength="80" value="${esc(v.name || '')}" placeholder="الاسم الأول واسم العيلة" autocomplete="name">
        </div>
        <div class="field">
          <label for="su-phone">رقم الموبايل</label>
          <input id="su-phone" name="phone" type="tel" inputmode="tel" required maxlength="20" value="${esc(v.phone || '')}" placeholder="01xxxxxxxxx" autocomplete="tel" dir="ltr">
        </div>
        <div class="field">
          <label for="su-nid">الرقم القومي</label>
          <input id="su-nid" name="nationalId" type="text" inputmode="numeric" maxlength="14" value="${esc(v.nationalId || '')}" dir="ltr" autocomplete="off">
          <span class="hint">١٤ رقم — المدرس بيقارنه ببطاقتك علشان يتأكد إن الحساب باسمك.</span>
        </div>
        <label class="check-line">
          <input type="checkbox" name="noNid" value="1"${v.noNid ? ' checked' : ''}>
          <span>معنديش رقم قومي لسه — هوريه للمدرس بنفسي</span>
        </label>
        <div class="field pw-field">
          <label for="su-pw">الباسورد</label>
          <input id="su-pw" name="password" type="password" required minlength="6" autocomplete="new-password" dir="ltr" placeholder="••••••">
          <button type="button" class="pw-eye" data-pw-toggle="su-pw">إظهار</button>
        </div>
        <div class="field">
          <label for="su-pw2">اكتب الباسورد تاني</label>
          <input id="su-pw2" name="confirm" type="password" required minlength="6" autocomplete="new-password" dir="ltr" placeholder="••••••">
        </div>
        <p class="signup-note">حسابك مش هيفتح غير لما المدرس يوافق عليه — هتقدر تدخل، بس مفيش كورسات لحد ساعتها.</p>
        <button class="btn btn-primary btn-block btn-lg" type="submit">اعمل الحساب</button>
      </form>
      <p class="login-help">عندك حساب؟ <a href="/login">ادخل من هنا</a>.${wa ? ` مش عارف تعمل إيه؟ <a href="${esc(wa)}" rel="noopener">كلّم المدرس</a>.` : ''}</p>`);
}

// ---------- sign in ----------
function loginPage({ site, error, phone, next }) {
  const wa = waLink(site.contact && site.contact.whatsapp);
  return shell(`
      <h1 class="page-title">دخول الطالب</h1>
      <p class="page-sub">رقم موبايلك والباسورد اللي اخترته وقت ما عملت الحساب.</p>
      ${error ? `<div class="banner banner-err">${esc(ERRORS[error] || ERRORS.credentials)}</div>` : ''}
      <form class="form" method="post" action="/login">
        <input type="hidden" name="next" value="${esc(next || '/')}">
        <div class="field">
          <label for="li-phone">رقم الموبايل</label>
          <input id="li-phone" name="phone" type="tel" inputmode="tel" required value="${esc(phone || '')}" placeholder="01xxxxxxxxx" autocomplete="tel" dir="ltr">
        </div>
        <div class="field pw-field">
          <label for="li-pw">الباسورد</label>
          <input id="li-pw" name="password" type="password" required placeholder="••••••" autocomplete="current-password" dir="ltr">
          <button type="button" class="pw-eye" data-pw-toggle="li-pw">إظهار</button>
        </div>
        <button class="btn btn-primary btn-block btn-lg" type="submit">دخول</button>
      </form>
      <details class="forgot">
        <summary>نسيت الباسورد؟</summary>
        <p>مفيش إيميل ولا لينك بيتحط هنا. كلّم المدرس${
          wa ? ` على <a href="${esc(wa)}" rel="noopener">واتساب</a>` : ''
        } وهو بيديك باسورد مؤقت بيدخل بيه مرة واحدة، وبعدها تختار باسورد جديد.</p>
      </details>
      <p class="login-help">معندكش حساب؟ <a href="/signup">اعمل واحد من هنا</a>.</p>`);
}

// ---------- waiting for the teacher ----------
function pendingPage({ site, student }) {
  const wa = waLink(site.contact && site.contact.whatsapp);
  return shell(`
      <div class="lock-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5.5c0 4.4-2.9 8.3-7 9.5-4.1-1.2-7-5.1-7-9.5V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg></div>
      <h1 class="page-title">حسابك اتعمل ✓</h1>
      <p class="page-sub">فاضل خطوة واحدة: المدرس يراجع بياناتك ويفتح لك الكورسات اللي انت مشترك فيها.</p>
      <div class="who-box"><span class="who-label">الاسم:</span><strong>${esc(student.name)}</strong><span class="who-phone" dir="ltr">${esc(student.phone)}</span></div>
      <p class="pending-note">دفعت خلاص؟ ابعت للمدرس رقم عملية التحويل — بيفتح حسابك على طول.</p>
      <div class="pending-steps">
        <div class="pending-step"><span class="step-n">1</span><div><b>المدرس بيراجع اسمك ورقمك${student.nationalId ? ' ورقمك القومي' : ''}.</b><p>بيتأكد إن الحساب باسمك انت بالظبط.</p></div></div>
        <div class="pending-step"><span class="step-n">2</span><div><b>بيفتح لك الكورسات.</b><p>بعد ما يتأكد من الاشتراك، الكورسات بتنزل على حسابك.</p></div></div>
        <div class="pending-step"><span class="step-n">3</span><div><b>ادخل تاني وهتلاقيها.</b><p>مش محتاج تعمل حساب جديد ولا كود — نفس الرقم والباسورد.</p></div></div>
      </div>
      <div class="result-actions">
        <a class="btn btn-primary" href="/">حدّث الصفحة</a>
        ${wa ? `<a class="btn btn-ghost" href="${esc(wa)}" rel="noopener">كلّم المدرس</a>` : ''}
      </div>
`);
}

// ---------- an access code ----------
const STATUS_ARABIC = {
  active: 'شغّال',
  issued: 'لسه ما استخدمش',
  expired: 'انتهت مدته',
  revoked: 'ملغي',
};

function codePage({ site, student, error, notice, grants }) {
  const rows = (grants || [])
    .map(
      (g) => `<div class="grant-card">
        <div class="grant-top">
          <span class="grant-what">${esc(g.label)}</span>
          <span class="pill pill-ok">مفتوح</span>
        </div>
        <div class="grant-meta">${
          g.expiresAt
            ? 'لحد ' + esc(fmtDate(g.expiresAt))
            : 'مفتوح لحد ما المدرس يقفله'
        }</div>
      </div>`
    )
    .join('');
  return `<section class="wrap section narrow">
    <div class="crumb"><a href="/">الرئيسية</a> <span>/</span> <span>كود فتح</span></div>
    <div class="card login-card">
      <h1 class="page-title">عندك كود؟</h1>
      <p class="page-sub">المدرس بيبعت كود لما يفتح لك درس معين أو كورس لمدة محددة. اكتبه هنا وهو بيفتح على حسابك انت بس.</p>
      ${notice ? `<div class="banner banner-ok">${esc(notice)}</div>` : ''}
      ${error ? `<div class="banner banner-err">${esc(ERRORS[error] || ERRORS.code)}</div>` : ''}
      <form class="form" method="post" action="/code">
        <div class="field">
          <label for="cd-code">الكود</label>
          <input id="cd-code" name="code" type="text" required class="code-input" placeholder="XXXX-XXXX" dir="ltr" autocapitalize="characters" autocomplete="off" spellcheck="false">
        </div>
        <button class="btn btn-primary btn-block btn-lg" type="submit">افتح الكود</button>
      </form>
    </div>
    ${
      rows
        ? `<div class="panel-head"><h2>مفتوح لك بكود</h2></div><div class="grant-list">${rows}</div>`
        : ''
    }
  </section>`;
}

// ---------- first-time / new password ----------
function setPasswordPage({ site, student, error, first, next }) {
  return shell(`
      <h1 class="page-title">${first ? 'اختار باسورد لحسابك' : 'غيّر الباسورد'}</h1>
      <p class="page-sub">${
        first
          ? 'الباسورد المؤقت اللي دخلت بيه بيتغير دلوقتي. اختار باسورد انت بس اللي تعرفه.'
          : 'اختار باسورد جديد لحسابك.'
      }</p>
      <div class="who-box"><span class="who-label">الحساب:</span><strong>${esc(student.name)}</strong><span class="who-phone" dir="ltr">${esc(
    student.phone
  )}</span></div>
      ${error ? `<div class="banner banner-err">${esc(ERRORS[error] || ERRORS.credentials)}</div>` : ''}
      <form class="form" method="post" action="/set-password">
        <input type="hidden" name="next" value="${esc(next || '/')}">
        <div class="field pw-field">
          <label for="pw-new">الباسورد الجديد</label>
          <input id="pw-new" name="password" type="password" required minlength="6" autocomplete="new-password" dir="ltr" placeholder="••••••">
          <button type="button" class="pw-eye" data-pw-toggle="pw-new">إظهار</button>
        </div>
        <div class="field">
          <label for="pw-confirm">اكتبه تاني</label>
          <input id="pw-confirm" name="confirm" type="password" required minlength="6" autocomplete="new-password" dir="ltr" placeholder="••••••">
        </div>
        <button class="btn btn-primary btn-block btn-lg" type="submit">احفظ الباسورد</button>
      </form>
      <p class="login-help">مش أقل من ٦ حروف أو أرقام. متقولش لحد — ده اللي بيمنع حد يدخل مكانك.</p>`);
}

// ---------- not available ----------
function lockedPage({ site, student, title, text }) {
  return `<section class="wrap section narrow">
    <div class="card login-card locked-card">
      <div class="lock-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10.5" width="16" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.6" r="1.3" fill="currentColor" stroke="none"/></svg></div>
      <h1 class="page-title">${esc(title || 'الصفحة دي مش متاحة لحسابك')}</h1>
      <p class="page-sub">${esc(
        text ||
          'الكورس ده مش من الكورسات اللي المدرس فتحها لك. لو محتاجه كلّمه وهو يضيفه لك.'
      )}</p>
      <div class="result-actions">
        <a class="btn btn-primary" href="/">ارجع للكورسات اللي عندك</a>
        <a class="btn btn-ghost" href="/code">عندي كود فتح</a>
      </div>
    </div>
  </section>`;
}

module.exports = {
  signupPage,
  loginPage,
  pendingPage,
  codePage,
  setPasswordPage,
  lockedPage,
  ERRORS,
  STATUS_ARABIC,
};
