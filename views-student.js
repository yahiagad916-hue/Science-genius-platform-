'use strict';
// Student sign-in, first-time password, and access-denied pages.
const { esc, layout } = require('./views');

const ERRORS = {
  credentials: 'الرقم أو الكود مش صح. راجع البيانات اللي المدرس بعتهولك.',
  phone: 'اكتب رقم الموبايل والكود أو الباسورد.',
  blocked: 'الحساب ده موقوف. كلّم المدرس علشان يفعّله تاني.',
  usePassword: 'انت عملت باسورد لحسابك، ادخل بيه. لو نسيته كلّم المدرس يعملك واحد جديد.',
  weak: 'الباسورد لازم ٦ حروف أو أرقام على الأقل.',
  mismatch: 'الباسوردين مش زي بعض.',
  session: 'لازم تسجل دخول الأول.',
};

function loginPage({ site, error, phone, next, student }) {
  return `<section class="wrap section narrow login-wrap">
    <div class="card login-card">
      <img class="login-mark" src="/assets/logo.png" alt="" width="72" height="72">
      <h1 class="page-title">دخول الطالب</h1>
      <p class="page-sub">اكتب رقم موبايلك، وبعده الباسورد بتاعك — أو الكود اللي المدرس بعتهولك أول مرة.</p>
      ${error ? `<div class="banner banner-err">${esc(ERRORS[error] || ERRORS.credentials)}</div>` : ''}
      <form class="form" method="post" action="/login">
        <input type="hidden" name="next" value="${esc(next || '/')}">
        <div class="field">
          <label for="li-phone">رقم الموبايل</label>
          <input id="li-phone" name="phone" type="tel" inputmode="tel" required value="${esc(phone || '')}" placeholder="01xxxxxxxxx" autocomplete="tel">
        </div>
        <div class="field pw-field">
          <label for="li-code">الباسورد أو الكود</label>
          <input id="li-code" name="code" type="password" required placeholder="الباسورد أو XXXX-XXXX" autocomplete="current-password" dir="ltr">
          <button type="button" class="pw-eye" data-pw-toggle="li-code">إظهار</button>
        </div>
        <button class="btn btn-primary btn-block btn-lg" type="submit">دخول</button>
      </form>
      <p class="login-help">أول مرة تدخل؟ اكتب الكود اللي المدرس بعتهولك، وبعدها هتختار باسورد وتدخل بيه من المرة الجاية.</p>
    </div>
  </section>`;
}

function setPasswordPage({ site, student, error, first, next }) {
  return `<section class="wrap section narrow login-wrap">
    <div class="card login-card">
      <img class="login-mark" src="/assets/logo.png" alt="" width="72" height="72">
      <h1 class="page-title">${first ? 'اختار باسورد لحسابك' : 'غيّر الباسورد'}</h1>
      <p class="page-sub">${
        first
          ? 'الكود اللي دخلت بيه ده للمرة الأولى بس. اختار باسورد انت بس اللي تعرفه، وهتدخل بيه من المرة الجاية.'
          : 'اختار باسورد جديد لحسابك.'
      }</p>
      <div class="who-box"><span class="who-label">الحساب:</span><strong>${esc(student.name)}</strong><span class="who-phone" dir="ltr">${esc(
    student.phone
  )}</span></div>
      ${error ? `<div class="banner banner-err">${esc(ERRORS[error] || ERRORS.credentials)}</div>` : ''}
      <form class="form" method="post" action="/set-password">
        <input type="hidden" name="next" value="${esc(next || '/')}">
        <div class="field">
          <label for="pw-new">الباسورد الجديد</label>
          <input id="pw-new" name="password" type="password" required minlength="6" autocomplete="new-password" dir="ltr" placeholder="••••••">
        </div>
        <div class="field">
          <label for="pw-confirm">اكتبه تاني</label>
          <input id="pw-confirm" name="confirm" type="password" required minlength="6" autocomplete="new-password" dir="ltr" placeholder="••••••">
        </div>
        <button class="btn btn-primary btn-block btn-lg" type="submit">احفظ الباسورد</button>
      </form>
      <p class="login-help">مش أقل من ٦ حروف أو أرقام. متقولش لحد — ده اللي بيمنع حد يدخل مكانك.</p>
    </div>
  </section>`;
}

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
      </div>
    </div>
  </section>`;
}

module.exports = { loginPage, setPasswordPage, lockedPage, ERRORS };
