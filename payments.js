'use strict';
// Manual payments: the student transfers by Vodafone Cash or InstaPay, sends the
// transfer reference, and the teacher confirms it. Nothing gives course access
// until the teacher confirms — the order alone never opens anything.
const crypto = require('crypto');
const store = require('./store');
const lib = require('./lib');
const studentAuth = require('./student-auth');
const views = require('./views');
const subscribeViews = require('./views-subscribe');

const METHODS = ['vodafone', 'instapay'];

// The public subscribe page is off unless the teacher turns it on in settings.
// Payment is optional: approving an account and opening a course is what lets a
// student in.
function publicEnabled(site) {
  return !!(site && site.payments && site.payments.publicEnabled === true);
}

function payInfo(site) {
  const p = (site && site.payments) || {};
  const vodafone = String(p.vodafone || '').trim();
  const instapay = String(p.instapay || '').trim();
  return {
    vodafone,
    instapay,
    note: String(p.note || '').trim(),
    ready: !!(vodafone || instapay),
  };
}

function maskPhone(phone) {
  const p = String(phone || '');
  if (p.length < 7) return p;
  return p.slice(0, 3) + '•••' + p.slice(-3);
}

function priceLabel(course) {
  const n = Number(course && course.price);
  if (!course || !isFinite(n) || n <= 0) return '';
  return n.toLocaleString('ar-EG') + ' جنيه';
}

// ---------- public pages ----------
function sendPaymentsOff(req, res, site) {
  lib.html(
    res,
    views.layout({
      site,
      title: 'الاشتراك مقفول حاليًا',
      body: subscribeViews.paymentsOffPage({ site }),
    })
  );
}

function sendSubscribe(req, res, site, opts) {
  const o = opts || {};
  if (!publicEnabled(site)) return sendPaymentsOff(req, res, site);
  lib.html(
    res,
    views.layout({
      site,
      title: 'اشترك في كورس',
      active: 'subscribe',
      body: subscribeViews.subscribePage({
        site,
        courses: store.listCourses(),
        pay: payInfo(site),
        error: o.error || '',
        values: o.values || {},
        priceLabel,
      }),
    }),
    o.status || 200
  );
}

async function handleSubscribePost(req, res, site) {
  // Nothing can be submitted while the page is closed, even by posting to the
  // URL directly.
  if (!publicEnabled(site)) return lib.redirect(res, '/subscribe');
  const fields = lib.parseForm(await lib.readBody(req, 128 * 1024));
  const name = String(fields.name || '').trim();
  const phone = studentAuth.normPhone(fields.phone);
  const courseId = String(fields.courseId || '').trim();
  const method = METHODS.includes(String(fields.method || '')) ? String(fields.method) : '';
  const reference = String(fields.reference || '').trim();
  const note = String(fields.note || '').trim().slice(0, 300);
  const values = { name, phone, courseId, method, reference, note };

  const course = store.getCourse(courseId);
  let error = '';
  if (name.length < 2) error = 'اكتب اسمك.';
  else if (phone.length < 10) error = 'اكتب رقم موبايل صح.';
  else if (!course) error = 'اختار الكورس اللي عايز تشترك فيه.';
  else if (!method) error = 'اختار حوّلت إزاي: فودافون كاش ولا إنستاباي.';
  else if (reference.length < 4) error = 'اكتب رقم عملية التحويل اللي ظهرلك في الرسالة.';
  if (error) return sendSubscribe(req, res, site, { error, values, status: 400 });

  const order = store.addOrder({
    id: 'ord_' + crypto.randomBytes(8).toString('hex'),
    no: store.nextOrderNo(),
    name,
    phone,
    courseId: course.id,
    courseTitle: course.title,
    method,
    reference,
    note,
    status: 'pending',
    createdAt: store.nowISO(),
    decidedAt: null,
    studentId: null,
    code: '',
    rejectReason: '',
  });
  return lib.redirect(res, '/subscribe/order/' + order.id);
}

function sendOrder(req, res, site, orderId) {
  const order = store.getOrder(orderId);
  if (!order) {
    return lib.html(
      res,
      views.layout({
        site,
        title: 'الطلب مش موجود',
        body: subscribeViews.missingOrderPage({ site }),
      }),
      404
    );
  }
  const student = order.studentId ? store.getStudent(order.studentId) : null;
  lib.html(
    res,
    views.layout({
      site,
      title: 'طلب اشتراك ' + 'SG-' + order.no,
      body: subscribeViews.orderPage({
        site,
        order,
        student,
        maskedPhone: maskPhone(order.phone),
        priceLabel,
      }),
    })
  );
}

// ---------- teacher decisions ----------
// Confirming is the only thing that grants access: it adds the course to the
// student's account, and creates that account if he has not signed up yet.
// No code changes hands: the student signs in with his own phone and password.
function confirmOrder(orderId) {
  const order = store.getOrder(orderId);
  if (!order) return { error: 'missing' };
  if (order.status === 'confirmed') {
    const existing = order.studentId ? store.getStudent(order.studentId) : null;
    return { order, student: existing, already: true };
  }
  const course = store.getCourse(order.courseId);
  if (!course) return { error: 'course' };

  const same = store.findStudentByPhone(order.phone);
  let student = same[0] || null;
  if (student) {
    const courseIds = Array.isArray(student.courseIds) ? student.courseIds.slice() : [];
    if (!courseIds.includes(course.id)) courseIds.push(course.id);
    // Paying and being confirmed is verification enough: approve as well, so a
    // student who signed up five minutes ago is not left waiting.
    student = store.saveStudent(
      Object.assign({}, student, {
        courseIds,
        approved: true,
        approvedAt: student.approvedAt || store.nowISO(),
      })
    );
  } else {
    student = store.saveStudent({
      id: store.id('st'),
      name: order.name,
      phone: order.phone,
      nationalId: null,
      nationalIdMissing: true,
      courseIds: [course.id],
      active: true,
      approved: true,
      approvedAt: store.nowISO(),
      passwordHash: null,
      forcePassword: false,
      sessionEpoch: 0,
      createdAt: store.nowISO(),
      signupAt: null,
      lastSignInAt: null,
      fromOrder: order.id,
    });
  }

  const saved = store.updateOrder(order.id, {
    status: 'confirmed',
    decidedAt: store.nowISO(),
    studentId: student.id,
    code: '',
    rejectReason: '',
  });
  return { order: saved, student };
}

function rejectOrder(orderId, reason) {
  const order = store.getOrder(orderId);
  if (!order) return { error: 'missing' };
  const saved = store.updateOrder(order.id, {
    status: 'rejected',
    decidedAt: store.nowISO(),
    rejectReason: String(reason || '').trim().slice(0, 200),
  });
  return { order: saved };
}

module.exports = {
  METHODS,
  publicEnabled,
  payInfo,
  maskPhone,
  priceLabel,
  sendPaymentsOff,
  sendSubscribe,
  handleSubscribePost,
  sendOrder,
  confirmOrder,
  rejectOrder,
};
