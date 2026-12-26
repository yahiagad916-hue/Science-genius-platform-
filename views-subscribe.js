'use strict';
// Public subscribe pages: transfer by Vodafone Cash / InstaPay, then wait for
// the teacher to confirm. Written for a phone first.
const { esc, fmtDate } = require('./views');

const METHOD_LABEL = { vodafone: 'فودافون كاش', instapay: 'إنستاباي' };

function subscribePage({ site, courses, pay, error, values, priceLabel }) {
  const v = values || {};
  const contact = (site && site.contact) || {};
  const courseOpts = courses
    .map(
      (c) =>
        `<option value="${esc(c.id)}"${v.courseId === c.id ? ' selected' : ''}>${esc(c.title)}${
          priceLabel(c) ? ' — ' + esc(priceLabel(c)) : ''
        }</option>`
    )
    .join('');

  const courseCards = courses
    .map(
      (c) => `<div class="pay-course">
        <div class="pay-course-main">
          <div class="pay-course-t">${esc(c.title)}</div>
          <div class="pay-course-s">${esc(c.subject || '')}${c.description ? ' · ' + esc(c.description) : ''}</div>
        </div>
        <div class="pay-price${priceLabel(c) ? '' : ' is-empty'}">${esc(priceLabel(c) || 'السعر لسه متحددش')}</div>
      </div>`
    )
    .join('');

  const methods = pay.ready
    ? `<div class="pay-methods">
        ${pay.vodafone ? `<div class="pay-method"><div class="pay-method-k">فودافون كاش</div><div class="pay-method-v" dir="ltr">${esc(pay.vodafone)}</div></div>` : ''}
        ${pay.instapay ? `<div class="pay-method"><div class="pay-method-k">إنستاباي</div><div class="pay-method-v" dir="ltr">${esc(pay.instapay)}</div></div>` : ''}
      </div>
      ${pay.note ? `<p class="pay-note">${esc(pay.note)}</p>` : ''}`
    : `<div class="banner banner-warn">
        <strong>الدفع لسه متظبطش.</strong>
        <span>المدرس لسه محطش رقم المحفظة. كلّمه وهو يبعتهولك، أو ارجع للصفحة دي بعد شوية.</span>
        ${contact.phone ? `<a class="banner-link" href="tel:${esc(contact.phone)}" dir="ltr">${esc(contact.phone)}</a>` : ''}
      </div>`;

  const methodTile = (key, label, hint) => `<label class="method-tile">
      <input type="radio" name="method" value="${key}"${v.method === key ? ' checked' : ''}>
      <span class="method-tile-b">
        <span class="method-tile-t">${esc(label)}</span>
        <span class="method-tile-s">${esc(hint)}</span>
      </span>
    </label>`;

  return `<section class="wrap section narrow">
    <h1 class="page-title">اشترك في كورس</h1>
    <p class="page-sub">حوّل المبلغ على فودافون كاش أو إنستاباي، وبعدها اكتب رقم عملية التحويل هنا. المدرس بيراجع التحويل وبيفعّلك الكورس.</p>

    ${error ? `<div class="banner banner-err">${esc(error)}</div>` : ''}

    ${courseCards ? `<div class="pay-list">${courseCards}</div>` : '<p class="muted">مفيش كورسات متاحة دلوقتي.</p>'}

    ${methods}

    <form class="form pay-form" method="post" action="/subscribe">
      <div class="grid-2">
        <div class="field"><label for="p-name">اسمك</label>
          <input id="p-name" name="name" type="text" required value="${esc(v.name || '')}" placeholder="اسمك زي ما المدرس يعرفه"></div>
        <div class="field"><label for="p-phone">رقم الموبايل</label>
          <input id="p-phone" name="phone" type="tel" inputmode="tel" required dir="ltr" value="${esc(v.phone || '')}" placeholder="01xxxxxxxxx"></div>
      </div>
      <div class="field"><label for="p-course">الكورس</label>
        <select id="p-course" name="courseId" required>${courseOpts}</select></div>
      <div class="field"><label>حوّلت إزاي؟</label>
        <div class="method-grid">
          ${methodTile('vodafone', 'فودافون كاش', 'من المحفظة أو من أي فرع')}
          ${methodTile('instapay', 'إنستاباي', 'من التطبيق بتاعك')}
        </div>
      </div>
      <div class="field"><label for="p-ref">رقم عملية التحويل</label>
        <input id="p-ref" name="reference" type="text" required dir="ltr" value="${esc(v.reference || '')}" placeholder="مثال: 512345678">
        <span class="hint">الرقم اللي في رسالة التأكيد بعد ما حوّلت.</span></div>
      <div class="field"><label for="p-note">ملاحظة (اختياري)</label>
        <input id="p-note" name="note" type="text" value="${esc(v.note || '')}" placeholder="لو حوّلت من رقم تاني اكتبه هنا"></div>
      <button class="btn btn-primary btn-block btn-lg" type="submit">ابعت الطلب</button>
      <p class="form-note">لما المدرس يأكد التحويل بيوصلك كود الدخول، وتقدر تدخل وتشوف الكورس.</p>
    </form>
  </section>`;
}

function orderPage({ site, order, student, maskedPhone, priceLabel }) {
  const status =
    order.status === 'confirmed'
      ? '<span class="pill pill-ok">اتأكد ✓</span>'
      : order.status === 'rejected'
        ? '<span class="pill pill-off">مرفوض</span>'
        : '<span class="pill pill-warn">مستني التأكيد</span>';

  const course = { price: order.price };
  const rows = [
    ['الاسم', order.name],
    ['الموبايل', maskedPhone],
    ['الكورس', order.courseTitle || order.courseId],
    ['حوّلت بـ', METHOD_LABEL[order.method] || order.method],
    ['رقم العملية', order.reference],
    ['وقت الطلب', fmtDate(order.createdAt)],
  ]
    .map(
      ([k, val]) =>
        `<div class="order-row"><span class="order-k">${esc(k)}</span><span class="order-v"${k === 'رقم العملية' || k === 'الموبايل' ? ' dir="ltr"' : ''}>${esc(val || '—')}</span></div>`
    )
    .join('');

  const codeBlock =
    order.status === 'confirmed'
      ? student
        ? `<div class="banner banner-ok">الكورس اتفعّل على حسابك ✓ ادخل برقم موبايلك والباسورد بتاعك.</div>`
        : `<div class="banner banner-ok">تم تأكيد الاشتراك ✓ اعمل حسابك على المنصة بنفس رقم الموبايل ده، والكورس هيتفتح لك على طول.</div>`
      : '';

  const rejectedBlock =
    order.status === 'rejected'
      ? `<div class="banner banner-err">الطلب اترفض${order.rejectReason ? ': ' + esc(order.rejectReason) : '.'} كلّم المدرس لو في حاجة مش واضحة.</div>`
      : '';

  const lead =
    order.status === 'confirmed'
      ? 'تم تأكيد اشتراكك.'
      : order.status === 'rejected'
        ? 'الطلب ده ماتأكدش.'
        : 'وصلنا طلبك، والمدرس بيراجع التحويل. احفظ الصفحة دي عشان ترجع تشوف الرد.';

  return `<section class="wrap section narrow">
    <div class="card order-card">
      <div class="order-top">
        <span class="order-label">طلب اشتراك</span>
        ${status}
      </div>
      <div class="order-no">SG-${esc(String(order.no))}</div>
      <p class="order-lead">${esc(lead)}</p>
      ${rejectedBlock}
      ${codeBlock}
      <div class="order-rows">${rows}</div>
      ${
        order.status === 'confirmed'
          ? `<a class="btn btn-primary btn-block btn-lg" href="${student ? '/login' : '/signup'}">${student ? 'دخول الطلاب' : 'اعمل حسابك'}</a>`
          : `<a class="btn btn-ghost btn-block" href="/subscribe">ابعت طلب تاني</a>`
      }
      <a class="btn btn-ghost btn-block" href="/">الرئيسية</a>
    </div>
  </section>`;
}

function waLink(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 8 ? 'https://wa.me/' + digits : '';
}

// Shown instead of the form when the teacher has the public subscribe page off.
function paymentsOffPage({ site }) {
  const contact = (site && site.contact) || {};
  const wa = waLink(contact.whatsapp || contact.phone);
  return `<section class="wrap section narrow">
    <div class="card login-card">
      <div class="lock-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10.5" width="16" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.6" r="1.3" fill="currentColor" stroke="none"/></svg></div>
      <h1 class="page-title">الاشتراك مقفول حاليًا</h1>
      <p class="page-sub">المنصة مش بتستقبل طلبات اشتراك دلوقتي. لو عايز تشترك، كلّم المدرس وهو بيفتح لك الكورس على حسابك مباشرة.</p>
      <div class="result-actions">
        <a class="btn btn-primary" href="/">ارجع للرئيسية</a>
        ${wa ? `<a class="btn btn-ghost" href="${esc(wa)}" rel="noopener">كلّم المدرس</a>` : ''}
      </div>
    </div>
  </section>`;
}

function missingOrderPage({ site }) {
  return `<section class="wrap section narrow">
    <div class="card order-card">
      <h1 class="page-title">الطلب مش موجود</h1>
      <p class="page-sub">اللينك ده مش صح أو الطلب اتمسح. لو لسه بتحوّل، ابعت طلب جديد.</p>
      <a class="btn btn-primary btn-block" href="/subscribe">صفحة الاشتراك</a>
    </div>
  </section>`;
}

module.exports = { subscribePage, orderPage, missingOrderPage, paymentsOffPage, METHOD_LABEL };
