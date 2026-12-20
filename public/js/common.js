(function () {
  'use strict';

  window.STYLE_LABELS = window.STYLE_LABELS || {
    scandinavian: 'Скандинавский', loft: 'Лофт', minimalism: 'Минимализм'
  };
  window.ROOM_LABELS = window.ROOM_LABELS || {
    living: 'Гостиная', bedroom: 'Спальня', kitchen: 'Кухня', office: 'Кабинет', bathroom: 'Ванная'
  };
  window.CATEGORY_LABELS = { all: 'Все товары', materials: 'Отделка', furniture: 'Мебель', decor: 'Декор' };

  window.currentUser = null;

  window.getQuery = function (name) {
    var match = new RegExp('[?&]' + encodeURIComponent(name) + '=([^&]*)').exec(window.location.search);
    return match ? decodeURIComponent(match[1].replace(/\+/g, ' ')) : '';
  };

  window.getPaletteFromQuery = function () {
    var raw = window.getQuery('palette');
    return raw ? raw.split(',').filter(function (c) { return /^#[0-9a-f]{6}$/i.test(c); }).slice(0, 8) : [];
  };

  window.formatPrice = function (value) {
    var number = Number(value) || 0;
    return number.toLocaleString('ru-RU') + ' ₽';
  };

  window.label = function (kind, value) {
    var map = kind === 'style' ? window.STYLE_LABELS : kind === 'room' ? window.ROOM_LABELS : window.CATEGORY_LABELS;
    return (map && map[value]) || value || '—';
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  window.escapeHtml = escapeHtml;

  window.placeholderImage = function (name, color) {
    var letter = escapeHtml(String(name || 'D').charAt(0).toUpperCase());
    var tint = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#b9a99a';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">' +
      '<rect width="400" height="300" fill="#f5f1eb"/>' +
      '<circle cx="200" cy="140" r="80" fill="' + tint + '" opacity="0.32"/>' +
      '<text x="200" y="170" font-family="Arial" font-size="84" fill="' + tint + '" text-anchor="middle">' + letter + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };

  window.imageAttrs = function (src, name, color) {
    var placeholder = window.placeholderImage(name, color);
    return 'src="' + escapeHtml(src || placeholder) + '" ' +
      'onerror="this.onerror=null;this.src=\'' + placeholder.replace(/'/g, '%27') + '\'"';
  };

  window.toast = function (message) {
    var el = document.getElementById('dm-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'dm-toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(window.__dmToastTimer);
    window.__dmToastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  };

  window.openModal = function (id) {
    var el = document.getElementById(id);
    if (el) el.classList.add('open');
  };
  window.closeModal = function (id) {
    var el = document.getElementById(id);
    if (el) el.classList.remove('open');
  };

  window.ROLE_LABELS = window.ROLE_LABELS || {
    user: 'Пользователь', admin: 'Администратор', developer: 'Разработчик'
  };

  var baseNavItems = [
    { href: '/index.html', label: 'Главная', key: 'index' },
    { href: '/catalog.html', label: 'Каталог', key: 'catalog' },
    { href: '/projects.html', label: 'Проекты', key: 'projects' },
    { href: '/cart.html', label: 'Корзина', key: 'cart' }
  ];
  var roleNavItems = {
    user: [],
    admin: [{ href: '/admin.html', label: 'Админка', key: 'admin' }],
    developer: [
      { href: '/plugins.html', label: 'Плагины', key: 'plugins' },
      { href: '/docs.html', label: 'Документация', key: 'docs' }
    ]
  };

  function logoHtml() {
    return '<a class="logo" href="/index.html"><span class="logo-mark">D</span><span>Decor<span>Match</span></span></a>';
  }

  function headerHtml(active) {
    var user = window.currentUser;
    if (!user) {
      return '<header class="site-header"><div class="container header-inner">' + logoHtml() +
        '<nav class="nav"></nav><div class="header-actions">' +
        '<a class="btn btn-primary btn-sm" href="/login.html">Войти в систему</a>' +
        '</div></div></header>';
    }
    var items = baseNavItems.concat(roleNavItems[user.role] || []);
    var links = items.map(function (item) {
      return '<a href="' + item.href + '" class="' + (item.key === active ? 'active' : '') + '">' + item.label + '</a>';
    }).join('');
    var actions = '<span class="badge badge-blue">' + escapeHtml(window.ROLE_LABELS[user.role] || user.role) + '</span>' +
      '<a class="btn btn-ghost btn-sm" href="/cabinet.html">' + escapeHtml(user.name) + '</a>' +
      '<button class="btn btn-outline btn-sm" id="logout-btn">Выйти</button>';
    return '<header class="site-header"><div class="container header-inner">' + logoHtml() +
      '<nav class="nav">' + links + '</nav>' +
      '<div class="header-actions">' + actions + '</div></div></header>';
  }

  function footerHtml() {
    var user = window.currentUser;
    return '<footer class="site-footer"><div class="container footer-inner">' +
      '<div>© 2026 DecorMatch · Подбор декора по фотографии помещения</div>' +
      (user
        ? '<div>Каталог: Лемана ПРО / демо-режим · <a href="/docs.html">API плагинов</a></div>'
        : '<div>Войдите в систему, чтобы сохранять проекты и подборки</div>') +
      '</div></footer>';
  }

  /* Кнопка техподдержки доступна только обычному пользователю */
  function supportWidgetHtml() {
    return '<button class="support-fab" id="support-fab" type="button" title="Техническая поддержка">?</button>' +
      '<div class="modal-backdrop" id="support-modal"><div class="modal card">' +
      '<div class="modal-head"><h3>Техническая поддержка</h3>' +
      '<button class="btn btn-ghost btn-sm" data-close-modal="support-modal">✕</button></div>' +
      '<p class="small muted">Опишите проблему — заявка сохранится в системе.</p>' +
      '<form id="support-form">' +
      '<div class="field"><label for="support-subject">Тема</label><select id="support-subject">' +
      '<option>Подбор декора</option><option>Проект и корзина</option><option>Каталог и цены</option><option>Другое</option>' +
      '</select></div>' +
      '<div class="field"><label for="support-message">Сообщение</label><textarea id="support-message" rows="5" required placeholder="Что пошло не так?"></textarea></div>' +
      '<div class="error-text hidden" id="support-error"></div>' +
      '<div class="inline mt-16"><button class="btn btn-primary" type="submit">Отправить</button>' +
      '<button class="btn btn-outline" type="button" data-close-modal="support-modal">Отмена</button></div>' +
      '</form></div></div>';
  }

  window.updateSupportWidget = function () {
    var old = document.getElementById('support-widget');
    if (old) old.parentNode.removeChild(old);
    var user = window.currentUser;
    if (!user || user.role !== 'user') return;
    var wrap = document.createElement('div');
    wrap.id = 'support-widget';
    wrap.innerHTML = supportWidgetHtml();
    document.body.appendChild(wrap);
    document.getElementById('support-fab').addEventListener('click', function () {
      window.openModal('support-modal');
    });
    document.getElementById('support-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var errorBox = document.getElementById('support-error');
      errorBox.classList.add('hidden');
      window.apiPost('/api/support', {
        subject: document.getElementById('support-subject').value,
        message: document.getElementById('support-message').value
      }).then(function () {
        window.closeModal('support-modal');
        document.getElementById('support-form').reset();
        window.toast('Заявка отправлена в поддержку');
      }).catch(function (err) {
        errorBox.textContent = err.message;
        errorBox.classList.remove('hidden');
      });
    });
  };

  window.isMember = function () {
    return !!(window.currentUser && window.currentUser.role !== 'developer' && window.currentUser.role !== 'admin');
  };

  window.requireMember = function () {
    return window.loadCurrentUser().then(function (user) {
      if (!user) {
        window.location.replace('/login.html?next=' + encodeURIComponent(window.location.pathname + window.location.search));
        return null;
      }
      return user;
    });
  };

  window.renderChrome = function (active) {
    window.__activeNav = active;
    var header = document.getElementById('site-header');
    var footer = document.getElementById('site-footer');
    if (header) header.innerHTML = headerHtml(active);
    if (footer) footer.innerHTML = footerHtml();
    var logout = document.getElementById('logout-btn');
    if (logout) {
      logout.addEventListener('click', function () {
        window.apiPost('/api/auth/logout').then(function () {
          localStorage.removeItem('dm_active_project');
          window.location.href = '/index.html';
        });
      });
    }
    window.updateSupportWidget();
  };

  window.loadCurrentUser = function () {
    return window.apiGet('/api/auth/me').then(function (data) {
      window.currentUser = data.user;
      if (typeof window.__activeNav !== 'undefined') window.renderChrome(window.__activeNav);
      return data.user;
    }).catch(function () {
      window.currentUser = null;
      if (typeof window.__activeNav !== 'undefined') window.renderChrome(window.__activeNav);
      return null;
    });
  };

  /* Гостевой список покупок и выбор проекта */

  window.getGuestItems = function () {
    try {
      return JSON.parse(localStorage.getItem('dm_guest_items') || '[]');
    } catch (e) { return []; }
  };

  window.setGuestItems = function (items) {
    localStorage.setItem('dm_guest_items', JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('dm-basket-changed', { detail: items }));
  };

  window.addGuestItem = function (productId, quantity) {
    var items = window.getGuestItems();
    var found = items.filter(function (i) { return i.productId === productId; })[0];
    if (found) found.quantity += quantity || 1;
    else items.push({ productId: productId, quantity: quantity || 1 });
    window.setGuestItems(items);
  };

  window.removeGuestItem = function (productId) {
    window.setGuestItems(window.getGuestItems().filter(function (i) { return i.productId !== productId; }));
  };

  window.getActiveProjectId = function () { return localStorage.getItem('dm_active_project') || ''; };
  window.setActiveProjectId = function (id) { localStorage.setItem('dm_active_project', id || ''); };

  window.addToProject = function (productId, quantity) {
    var qty = Number(quantity) || 1;
    var activeId = window.getActiveProjectId();
    if (window.isMember() && activeId) {
      return window.apiPost('/api/projects/' + encodeURIComponent(activeId) + '/items', {
        productId: productId, quantity: qty
      }).then(function () {
        window.toast('Товар добавлен в проект');
        return true;
      }).catch(function (err) {
        window.toast(err.message);
        return false;
      });
    }
    window.addGuestItem(productId, qty);
    window.toast('Товар добавлен в список покупок');
    return Promise.resolve(true);
  };

  window.renderProductCard = function (product, options) {
    options = options || {};
    var styles = (product.styles || []).map(function (s) {
      return '<span class="chip">' + escapeHtml(window.label('style', s)) + '</span>';
    }).join('');
    var score = product.matchScore != null
      ? '<span class="badge badge-green">Совпадение ' + product.matchScore + '%</span>' : '';
    var action = options.selectable
      ? '<label class="inline small"><input type="checkbox" data-match-select="' + escapeHtml(product.id) + '"' +
        (options.checked ? ' checked' : '') + '> В подборке</label>'
      : '<button class="btn btn-primary btn-sm" data-add="' + escapeHtml(product.id) + '">' +
        (options.buttonText || 'Добавить в проект') + '</button>';
    var source = product.source === 'lemanapro'
      ? '<span class="badge badge-blue">Лемана ПРО</span>'
      : (String(product.source || '').indexOf('plugin:') === 0 ? '<span class="badge badge-accent">Плагин</span>' : '');
    var view3d = options.show3d && product.model3d
      ? '<button class="btn btn-outline btn-sm product-3d-btn" type="button" data-view-3d="' +
        escapeHtml(product.id) + '">Посмотреть в 3D</button>'
      : '';
    return '<article class="product-card">' +
      '<div class="product-image"><img ' + window.imageAttrs(product.image, product.name, product.color) + ' alt="' + escapeHtml(product.name) + '">' +
      '<span class="badge">' + escapeHtml(window.label('category', product.category)) + '</span></div>' +
      '<div class="product-body">' +
      '<div class="inline">' + score + source + '</div>' +
      '<div class="product-title">' + escapeHtml(product.name) + '</div>' +
      '<div class="product-meta"><span class="swatch" style="background:' + escapeHtml(product.color) + '"></span>' +
      escapeHtml(product.colorName || product.color) + ' · ' + escapeHtml(product.material || '') + '</div>' +
      (product.description ? '<p class="product-desc">' + escapeHtml(product.description) + '</p>' : '') +
      '<div class="chips">' + styles + '</div>' +
      '<div class="product-price">' + window.formatPrice(product.price) + '</div>' +
      view3d + action +
      (product.source === 'lemanapro' && product.url && product.url !== '#' && product.url !== 'https://lemanapro.ru/'
        ? '<a class="btn btn-outline btn-sm" href="' + escapeHtml(product.url) + '" target="_blank" rel="noopener">Открыть в магазине</a>'
        : '<span class="small muted">Пример подбора · не для покупки</span>') +
      '</div></article>';
  };

  document.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-add]') : null;
    if (!target) return;
    event.preventDefault();
    window.addToProject(target.getAttribute('data-add'), 1);
  });

  document.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-close-modal]') : null;
    if (!target) return;
    window.closeModal(target.getAttribute('data-close-modal'));
  });

  window.renderCatalogStatus = function (container) {
    window.apiGet('/api/catalog/status').then(function (data) {
      if (!container) return;
      var isApi = data.source === 'lemanapro';
      container.innerHTML = '<span class="badge ' + (isApi ? 'badge-blue' : '') + '">' +
        (isApi ? 'Каталог Лемана ПРО' : 'Выборка Лемана ПРО') + '</span> ' +
        '<span class="small muted">' + escapeHtml(data.message || '') + '</span>';
    }).catch(function () { /* статус не критичен */ });
  };
})();
