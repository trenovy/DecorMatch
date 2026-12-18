(function () {
  'use strict';

  window.renderChrome('cabinet');

  window.requireMember().then(function (user) {
    if (!user) return;

    document.getElementById('cabinet-head').innerHTML =
      '<div class="inline" style="justify-content:space-between;flex-wrap:wrap;gap:16px">' +
      '<div><span class="eyebrow">Профиль</span><h1 class="mt-16">' + window.escapeHtml(user.name) + '</h1>' +
      '<p class="muted">' + window.escapeHtml(user.email) + '</p>' +
      '<div class="inline mt-16"><span class="badge badge-green">' +
      window.escapeHtml(window.ROLE_LABELS[user.role] || user.role) + '</span>' +
      '<span class="badge">С нами с ' + window.escapeHtml(String(user.createdAt || '').slice(0, 10)) + '</span></div></div>' +
      '<div class="avatar-big">' + window.escapeHtml(String(user.name).charAt(0).toUpperCase()) + '</div></div>';

    var links = [
      { href: '/index.html', icon: '🏠', title: 'Главная', text: 'Подобрать декор под фото или спроектировать ремонт' },
      { href: '/projects.html', icon: '📁', title: 'Проекты', text: 'Создавать, редактировать и сохранять проекты' },
      { href: '/cart.html', icon: '🛒', title: 'Корзина', text: 'Товары по каждому проекту и итоговая сумма' },
      { href: '/catalog.html', icon: '🛋️', title: 'Каталог', text: 'Отделка, мебель и декор с фильтрами' },
      { href: '/ai-room.html', icon: '🧠', title: '3D-конструктор', text: 'Идея ремонта с нейросетью и поворотом комнаты' },
      { href: '/profile.html', icon: '⚙️', title: 'Настройки', text: 'Данные профиля и смена пароля' }
    ];

    document.getElementById('cabinet-links').innerHTML = links.map(function (link) {
      return '<a class="feature cabinet-link" href="' + link.href + '">' +
        '<div class="feature-icon">' + link.icon + '</div><h3>' + link.title + '</h3>' +
        '<p>' + link.text + '</p></a>';
    }).join('');
  });
})();
