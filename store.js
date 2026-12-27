'use strict';
// Tiny JSON store. One file per collection, atomic writes, no dependencies.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cloud = require('./cloud');

// DATA_DIR lets the test suite run against a throwaway copy of the collections.
// Production never sets it.
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
try {
  fs.mkdirSync(DATA, { recursive: true });
} catch (e) {}

const FILES = {
  site: 'site.json',
  courses: 'courses.json',
  lessons: 'lessons.json',
  exams: 'exams.json',
  homework: 'homework.json',
  attempts: 'attempts.json',
  students: 'students.json',
  orders: 'orders.json',
  codes: 'codes.json',
};

function fileFor(name) {
  const f = FILES[name];
  if (!f) throw new Error('unknown collection: ' + name);
  return path.join(DATA, f);
}

function read(name, fallback) {
  const p = fileFor(name);
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

function write(name, value) {
  const p = fileFor(name);
  const tmp = p + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, p);
  cloud.touch();
  return value;
}

function id(prefix) {
  // short, sortable-ish, readable ids
  const t = Date.now().toString(36).slice(-6);
  const r = crypto.randomBytes(4).toString('hex');
  return prefix + '_' + t + r;
}

function nowISO() {
  return new Date().toISOString();
}

// ---------- site ----------
function getSite() {
  return read('site', {
    brand: { name: 'ساينس جينيس', latin: 'Science Genius', tagline: '' },
    teacher: { name: '', bio: '' },
    contact: { phone: '', whatsapp: '', email: '', city: '' },
    payments: { vodafone: '', instapay: '', note: '' },
    years: [],
  });
}

function saveSite(site) {
  return write('site', site);
}

// ---------- courses ----------
function listCourses() {
  return read('courses', []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
}

function getCourse(courseId) {
  return listCourses().find((c) => c.id === courseId) || null;
}

function saveCourse(course) {
  const all = read('courses', []);
  const i = all.findIndex((c) => c.id === course.id);
  if (i >= 0) all[i] = course;
  else all.push(course);
  write('courses', all);
  return course;
}

function deleteCourse(courseId) {
  write('courses', read('courses', []).filter((c) => c.id !== courseId));
  // lessons of a deleted course go too, with their exams
  const lessons = read('lessons', []).filter((l) => l.courseId === courseId);
  for (const l of lessons) deleteLesson(l.id);
}

// ---------- lessons ----------
function listLessons() {
  return read('lessons', []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
}

function lessonsOfCourse(courseId) {
  return listLessons().filter((l) => l.courseId === courseId);
}

function getLesson(lessonId) {
  return listLessons().find((l) => l.id === lessonId) || null;
}

function saveLesson(lesson) {
  const all = read('lessons', []);
  const i = all.findIndex((l) => l.id === lesson.id);
  if (i >= 0) all[i] = lesson;
  else all.push(lesson);
  write('lessons', all);
  return lesson;
}

function deleteLesson(lessonId) {
  write('lessons', read('lessons', []).filter((l) => l.id !== lessonId));
  write('exams', read('exams', []).filter((e) => e.lessonId !== lessonId));
}

// ---------- exams ----------
function listExams() {
  return read('exams', []);
}

function getExam(examId) {
  return listExams().find((e) => e.id === examId) || null;
}

function examOfLesson(lessonId) {
  return listExams().find((e) => e.lessonId === lessonId) || null;
}

function saveExam(exam) {
  const all = read('exams', []);
  const i = all.findIndex((e) => e.id === exam.id);
  if (i >= 0) all[i] = exam;
  else all.push(exam);
  write('exams', all);
  return exam;
}

function deleteExamOfLesson(lessonId) {
  write('exams', read('exams', []).filter((e) => e.lessonId !== lessonId));
}

// ---------- homework ----------
function listHomework() {
  return read('homework', []).slice().sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1));
}

function homeworkOfLesson(lessonId) {
  return listHomework().filter((h) => h.lessonId === lessonId);
}

function getHomework(hwId) {
  return read('homework', []).find((h) => h.id === hwId) || null;
}

function addHomework(entry) {
  const all = read('homework', []);
  all.push(entry);
  write('homework', all);
  return entry;
}

function updateHomework(hwId, patch) {
  const all = read('homework', []);
  const i = all.findIndex((h) => h.id === hwId);
  if (i < 0) return null;
  all[i] = Object.assign({}, all[i], patch);
  write('homework', all);
  return all[i];
}

function deleteHomework(hwId) {
  const all = read('homework', []);
  const i = all.findIndex((h) => h.id === hwId);
  if (i < 0) return null;
  const [removed] = all.splice(i, 1);
  write('homework', all);
  return removed;
}

// ---------- exam attempts ----------
function listAttempts() {
  return read('attempts', []).slice().sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1));
}

function getAttempt(attemptId) {
  return read('attempts', []).find((a) => a.id === attemptId) || null;
}

function addAttempt(attempt) {
  const all = read('attempts', []);
  all.push(attempt);
  write('attempts', all);
  return attempt;
}

// ---------- students ----------
function listStudents() {
  return read('students', []).slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function getStudent(studentId) {
  return read('students', []).find((s) => s.id === studentId) || null;
}

function findStudentByPhone(phone) {
  const list = read('students', []);
  return list.filter((s) => s.phone === phone);
}

function findStudentByCode(code) {
  const list = read('students', []);
  return list.find((s) => s.code === code) || null;
}

function saveStudent(student) {
  const all = read('students', []);
  const i = all.findIndex((s) => s.id === student.id);
  if (i >= 0) all[i] = student;
  else all.push(student);
  write('students', all);
  return student;
}

function deleteStudent(studentId) {
  write('students', read('students', []).filter((s) => s.id !== studentId));
  // his access codes go with him
  write('codes', read('codes', []).filter((c) => c.studentId !== studentId));
}

// ---------- access codes (grants) ----------
function listCodes() {
  return read('codes', []).slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function getCode(codeId) {
  return read('codes', []).find((c) => c.id === codeId) || null;
}

function addCode(code) {
  const all = read('codes', []);
  all.push(code);
  write('codes', all);
  return code;
}

function updateCode(codeId, patch) {
  const all = read('codes', []);
  const i = all.findIndex((c) => c.id === codeId);
  if (i < 0) return null;
  all[i] = Object.assign({}, all[i], patch);
  write('codes', all);
  return all[i];
}

// ---------- payment orders (manual transfer: Vodafone Cash / InstaPay) ----------
function listOrders() {
  return read('orders', []).slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function getOrder(orderId) {
  return read('orders', []).find((o) => o.id === orderId) || null;
}

function addOrder(order) {
  const all = read('orders', []);
  all.push(order);
  write('orders', all);
  return order;
}

function updateOrder(orderId, patch) {
  const all = read('orders', []);
  const i = all.findIndex((o) => o.id === orderId);
  if (i < 0) return null;
  all[i] = Object.assign({}, all[i], patch);
  write('orders', all);
  return all[i];
}

function nextOrderNo() {
  const all = read('orders', []);
  let max = 1000;
  for (const o of all) {
    const n = Number(o.no) || 0;
    if (n > max) max = n;
  }
  return max + 1;
}

// ---------- session / cookie secret ----------
// Set APP_SECRET on the host and sessions survive every redeploy. Without it we
// fall back to a generated file, which only survives while the disk does.
function sessionSecret() {
  const env = String(process.env.APP_SECRET || '').trim();
  if (env.length >= 16) return env;
  // Sessions have to survive a redeploy, and the container's filesystem does not.
  // The GitHub token is already a long random secret held in the environment, so
  // it doubles as the fallback signing key when APP_SECRET is not set.
  const token = String(process.env.GITHUB_TOKEN || '').trim();
  if (token.length >= 16) return crypto.createHash('sha256').update('sg-session:' + token).digest('hex');
  return adminSecret();
}

// ---------- admin secret ----------
function adminSecret() {
  const p = path.join(DATA, 'secret.key');
  try {
    return fs.readFileSync(p, 'utf8').trim();
  } catch (e) {
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(p, s, { mode: 0o600 });
    return s;
  }
}

module.exports = {
  DATA,
  read,
  write,
  id,
  nowISO,
  getSite,
  saveSite,
  listCourses,
  getCourse,
  saveCourse,
  deleteCourse,
  listLessons,
  lessonsOfCourse,
  getLesson,
  saveLesson,
  deleteLesson,
  listExams,
  getExam,
  examOfLesson,
  saveExam,
  deleteExamOfLesson,
  listHomework,
  homeworkOfLesson,
  getHomework,
  addHomework,
  updateHomework,
  deleteHomework,
  listAttempts,
  getAttempt,
  addAttempt,
  listStudents,
  getStudent,
  findStudentByPhone,
  findStudentByCode,
  saveStudent,
  deleteStudent,
  listCodes,
  getCode,
  addCode,
  updateCode,
  sessionSecret,
  listOrders,
  getOrder,
  addOrder,
  updateOrder,
  nextOrderNo,
  adminSecret,
};
