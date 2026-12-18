(function () {
  'use strict';

  window.renderChrome('');
  var errorBox = document.getElementById('auth-error');
  var loginForm = document.getElementById('login-form');
  var registerForm = document.getElementById('register-form');
  var next = window.getQuery('next') || '/cabinet.html';

  function applyDemo(email, password) {
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (tab) {
      tab.classList.toggle('active', tab.getAttribute('data-tab') === 'login');
    });
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
    document.getElementById('login-email').value = email;
    document.getElementById('login-password').value = password;
    errorBox.classList.add('hidden');
  }

  Array.prototype.forEach.call(document.querySelectorAll('.demo-account'), function (row) {
    row.addEventListener('click', function () {
      applyDemo(row.getAttribute('data-email'), row.getAttribute('data-password'));
    });
  });
  document.getElementById('fill-user').addEventListener('click', function () {
    applyDemo('user@decormatch.ru', 'user123');
  });

  Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (tab) {
    tab.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (t) {
        t.classList.toggle('active', t === tab);
      });
      loginForm.classList.toggle('hidden', tab.getAttribute('data-tab') !== 'login');
      registerForm.classList.toggle('hidden', tab.getAttribute('data-tab') !== 'register');
      errorBox.classList.add('hidden');
    });
  });

  function handle(form, promise) {
    errorBox.classList.add('hidden');
    promise.then(function () {
      window.location.href = next;
    }).catch(function (err) {
      errorBox.textContent = err.message;
      errorBox.classList.remove('hidden');
    });
  }

  loginForm.addEventListener('submit', function (event) {
    event.preventDefault();
    handle(loginForm, window.apiPost('/api/auth/login', {
      email: document.getElementById('login-email').value,
      password: document.getElementById('login-password').value
    }));
  });

  registerForm.addEventListener('submit', function (event) {
    event.preventDefault();
    handle(registerForm, window.apiPost('/api/auth/register', {
      name: document.getElementById('reg-name').value,
      email: document.getElementById('reg-email').value,
      password: document.getElementById('reg-password').value,
      confirm: document.getElementById('reg-confirm').value
    }));
  });
})();
