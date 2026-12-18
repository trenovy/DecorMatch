(function () {
  'use strict';

  window.renderChrome('projects');
  var list = document.getElementById('projects-list');
  var empty = document.getElementById('projects-empty');

  var palettePresets = [
    { name: 'Светлая', colors: ['#e9e3d5', '#c8a06c', '#ded5c7'] },
    { name: 'Терракота', colors: ['#b76b4a', '#d8c9b2', '#e9dfcc'] },
    { name: 'Графит', colors: ['#353535', '#8f9297', '#7a5c43'] },
    { name: 'Шалфей', colors: ['#a8b5a0', '#e9e3d5', '#5b7f55'] }
  ];
  var selectedPalette = palettePresets[0].colors.slice();

  function renderPaletteOptions() {
    var container = document.getElementById('project-palette-options');
    container.innerHTML = '';
    palettePresets.forEach(function (preset) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-outline btn-sm';
      button.textContent = preset.name;
      button.addEventListener('click', function () {
        selectedPalette = preset.colors.slice();
        renderPalettePreview();
        Array.prototype.forEach.call(container.querySelectorAll('button'), function (b) {
          b.classList.toggle('btn-primary', b === button);
          b.classList.toggle('btn-outline', b !== button);
        });
      });
      container.appendChild(button);
    });
    container.querySelector('button').classList.add('btn-primary');
    container.querySelector('button').classList.remove('btn-outline');
    renderPalettePreview();
  }

  function renderPalettePreview() {
    var preview = document.getElementById('project-palette-preview');
    preview.innerHTML = selectedPalette.map(function (c) {
      return '<span class="swatch swatch-lg" style="background:' + c + '"></span>';
    }).join('');
  }

  function renderProjects(projects) {
    list.innerHTML = projects.map(function (project) {
      var swatches = (project.palette || []).map(function (c) {
        return '<span class="swatch" style="background:' + c + '"></span>';
      }).join('');
      return '<article class="card project-card">' +
        '<div class="inline" style="justify-content:space-between"><span class="badge badge-accent">' +
        window.escapeHtml(window.label('room', project.room)) + '</span><span class="badge">' +
        window.escapeHtml(window.label('style', project.style)) + '</span></div>' +
        '<h3>' + window.escapeHtml(project.name) + '</h3>' +
        '<div class="meta">' + project.itemCount + ' товаров · ' + window.formatPrice(project.total) + '</div>' +
        '<div class="swatches">' + swatches + '</div>' +
        '<div class="footer"><a class="btn btn-primary btn-sm" href="/project.html?id=' + encodeURIComponent(project.id) + '">Открыть</a>' +
        '<a class="btn btn-outline btn-sm" href="/export/' + encodeURIComponent(project.id) + '" target="_blank">Экспорт</a>' +
        '<button class="btn btn-ghost btn-sm" data-delete="' + window.escapeHtml(project.id) + '">Удалить</button></div>' +
        '</article>';
    }).join('');
    empty.classList.toggle('hidden', projects.length > 0);
  }

  function loadProjects() {
    return window.apiGet('/api/projects').then(function (data) {
      renderProjects(data.projects);
    });
  }

  function renderGuest() {
    var items = window.getGuestItems();
    var container = document.getElementById('guest-items');
    if (!items.length) {
      container.innerHTML = '<p class="muted">Список пуст. Добавьте товары из каталога.</p>';
      return;
    }
    window.apiGet('/api/catalog').then(function (data) {
      var map = {};
      data.products.forEach(function (p) { map[p.id] = p; });
      var total = 0;
      var rows = items.map(function (item) {
        var product = map[item.productId];
        if (!product) return '';
        var line = product.price * item.quantity;
        total += line;
        return '<div class="line-item"><img ' + window.imageAttrs(product.image, product.name) + ' alt="">' +
          '<div><div class="name">' + window.escapeHtml(product.name) + '</div><div class="meta">' + item.quantity + ' шт.</div></div>' +
          '<div>' + window.formatPrice(line) + '</div>' +
          '<button class="btn btn-ghost btn-sm" data-guest-remove="' + window.escapeHtml(item.productId) + '">✕</button></div>';
      }).join('');
      container.innerHTML = rows + '<div class="total-row"><span>Итого</span><span>' + window.formatPrice(total) + '</span></div>' +
        '<a class="btn btn-primary mt-16" href="/catalog.html">Продолжить подбор</a>';
    });
  }

  document.getElementById('create-btn').addEventListener('click', function () {
    if (!window.currentUser) {
      window.location.href = '/login.html?next=/projects.html';
      return;
    }
    window.openModal('create-modal');
  });

  document.getElementById('create-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var error = document.getElementById('create-error');
    error.classList.add('hidden');
    var name = document.getElementById('project-name').value.trim();
    var room = document.getElementById('project-room').value;
    var style = document.getElementById('project-style').value;
    if (!name || !room || !style) {
      error.textContent = 'Выберите обязательные параметры проекта';
      error.classList.remove('hidden');
      return;
    }
    window.apiPost('/api/projects', {
      name: name, room: room, style: style,
      palette: selectedPalette, photoColors: [], photoName: ''
    }).then(function (data) {
      var guest = window.getGuestItems();
      window.setActiveProjectId(data.project.id);
      return Promise.all(guest.map(function (item) {
        return window.apiPost('/api/projects/' + data.project.id + '/items', {
          productId: item.productId, quantity: item.quantity
        });
      })).then(function () {
        if (guest.length) window.setGuestItems([]);
        window.closeModal('create-modal');
        event.target.reset();
        renderPaletteOptions();
        window.toast('Проект создан');
        return loadProjects().then(renderGuest);
      });
    }).catch(function (err) {
      error.textContent = err.message;
      error.classList.remove('hidden');
    });
  });

  list.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-delete]') : null;
    if (!button) return;
    if (!window.confirm('Удалить проект?')) return;
    window.apiDelete('/api/projects/' + encodeURIComponent(button.getAttribute('data-delete'))).then(function () {
      window.toast('Проект удалён');
      loadProjects();
    });
  });

  document.getElementById('guest-items').addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-guest-remove]') : null;
    if (!button) return;
    window.removeGuestItem(button.getAttribute('data-guest-remove'));
    renderGuest();
  });

  renderPaletteOptions();
  renderGuest();
  window.loadCurrentUser().then(function (user) {
    if (!user) {
      list.innerHTML = '';
      empty.classList.remove('hidden');
      document.getElementById('create-btn').textContent = 'Войти и создать проект';
      return;
    }
    return loadProjects();
  });
})();
