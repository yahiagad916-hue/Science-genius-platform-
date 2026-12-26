// Small progressive-enhancement helpers. Every flow works without this file.
(function () {
  'use strict';

  // ---- homework file picker label ----
  document.querySelectorAll('.file-drop input[type=file]').forEach(function (input) {
    input.addEventListener('change', function () {
      var label = input.closest('.file-drop');
      var text = label.querySelector('[data-file-label]');
      if (!text) return;
      if (input.files && input.files.length) {
        var f = input.files[0];
        var mb = (f.size / (1024 * 1024)).toFixed(1);
        text.textContent = f.name + ' · ' + mb + ' م.ب';
        label.classList.add('has-file');
      } else {
        text.textContent = 'اضغط لاختيار صورة أو PDF (حتى 15 م.ب)';
        label.classList.remove('has-file');
      }
    });
  });

  // ---- copy a student code ----
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var text = btn.getAttribute('data-copy') || '';
      var done = function () {
        var old = btn.textContent;
        btn.textContent = 'اتنسخ ✓';
        setTimeout(function () { btn.textContent = old; }, 1500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, done);
      } else {
        var ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(ta); done();
      }
    });
  });

  // ---- placeholder video cover ----
  document.querySelectorAll('[data-video-cover]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var video = btn.parentElement.querySelector('video');
      btn.remove();
      if (video) video.play().catch(function () {});
    });
  });

  // ---- show / hide the password field ----
  document.querySelectorAll('[data-pw-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.getElementById(btn.getAttribute('data-pw-toggle'));
      if (!input) return;
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'إخفاء' : 'إظهار';
    });
  });

  // ---- exam answered counter ----
  var progress = document.querySelector('[data-exam-progress]');
  var examForm = document.getElementById('exam-form');
  if (progress && examForm) {
    var total = examForm.querySelectorAll('.exam-q').length;
    var update = function () {
      var answered = 0;
      examForm.querySelectorAll('.exam-q').forEach(function (q) {
        if (q.querySelector('input[type=radio]:checked')) answered++;
      });
      progress.textContent =
        answered === 0
          ? 'لسه م جاوبت على ولا سؤال من ' + total
          : 'جاوبت ' + answered + ' من ' + total;
    };
    examForm.addEventListener('change', update);
    update();
  }

  // ---- teacher: exam question builder ----
  var builder = document.querySelector('[data-exam-builder]');
  if (!builder) return;
  var rowsBox = builder.querySelector('[data-q-rows]');
  var hidden = builder.querySelector('[data-exam-json]');

  function rowTemplate() {
    var wrap = document.createElement('div');
    wrap.className = 'q-row';
    wrap.innerHTML =
      '<div class="q-row-head"><span class="q-row-n">سؤال</span>' +
      '<button type="button" class="btn-mini btn-mini-danger" data-remove-q>حذف</button></div>' +
      '<textarea class="q-input" data-q-text rows="2" placeholder="نص السؤال"></textarea>' +
      '<div class="q-opts">' +
      [0, 1, 2, 3]
        .map(function (i) {
          return (
            '<input class="q-opt" data-q-opt="' + i + '" placeholder="الاختيار ' + 'أبجد'[i] + '">'
          );
        })
        .join('') +
      '</div>' +
      '<div class="q-meta"><label>الإجابة الصح <select data-q-correct>' +
      [0, 1, 2, 3]
        .map(function (i) {
          return '<option value="' + i + '">' + 'أبجد'[i] + '</option>';
        })
        .join('') +
      '</select></label>' +
      '<input class="q-explain" data-q-explain placeholder="الشرح (بيظهر بعد التصحيح)"></div>';
    return wrap;
  }

  builder.querySelector('[data-add-q]').addEventListener('click', function () {
    rowsBox.appendChild(rowTemplate());
  });

  builder.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-remove-q]');
    if (btn) btn.closest('.q-row').remove();
  });

  function collect() {
    var questions = [];
    rowsBox.querySelectorAll('.q-row').forEach(function (row) {
      var q = (row.querySelector('[data-q-text]').value || '').trim();
      var opts = [];
      row.querySelectorAll('[data-q-opt]').forEach(function (o) {
        opts.push((o.value || '').trim());
      });
      var correct = parseInt(row.querySelector('[data-q-correct]').value, 10) || 0;
      var explain = (row.querySelector('[data-q-explain]').value || '').trim();
      if (!q) return;
      if (opts.filter(Boolean).length < 2) return;
      questions.push({ q: q, options: opts, correct: correct, explain: explain });
    });
    return questions;
  }

  var form = builder.closest('form');
  form.addEventListener('submit', function () {
    hidden.value = JSON.stringify(collect());
  });
})();
