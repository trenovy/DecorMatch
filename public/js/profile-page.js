(function () {
  'use strict';
  window.renderChrome('');
  window.loadCurrentUser().then(function (user) {
    if (!user) {
      window.location.href = '/login.html?next=/profile.html';
      return;
    }
    document.getElementById('profile-title').textContent = user.name;
    document.getElementById('profile-email').textContent = user.email;
    document.getElementById('profile-role').textContent = user.role === 'admin' ? 'Администратор' : 'Пользователь';
  });

  document.getElementById('logout-btn').addEventListener('click', function () {
    window.apiPost('/api/auth/logout').then(function () {
      localStorage.removeItem('dm_active_project');
      window.location.href = '/index.html';
    });
  });
})();
