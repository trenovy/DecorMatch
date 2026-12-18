(function () {
  'use strict';

  window.renderChrome('projects');

  var projectId = window.getQuery('id');
  var currentProject = null;
  var currentItems = [];
  var palette = [];
  var chosenIds = [];
  var user = null;
  var allProducts = [];

  function renderPalette(colors) {
    document.getElementById('project-palette').innerHTML = colors.map(function (c) {
      return '<span class="swatch swatch-lg" style="background:' + window.escapeHtml(c) + '"></span>';
    }).join('') || '<span class="muted small">Палитра не выбрана</span>';
  }

  function renderItems(items) {
    var container = document.getElementById('project-items');
    if (!items.length) {
      container.innerHTML = '<div class="empty">Проект пуст. Добавьте товары из рекомендаций или каталога.</div>';
      return;
    }
    var total = 0;
    container.innerHTML = items.map(function (item) {
      var product = item.product;
      var line = (Number(product.price) || 0) * (item.quantity || 1);
      total += line;
      return '<div class="line-item"><img ' + window.imageAttrs(product.image, product.name) + ' alt="">' +
        '<div><div class="name">' + window.escapeHtml(product.name) + '</div>' +
        '<div class="meta">' + window.escapeHtml(product.colorName || '') + ' · ' + window.escapeHtml(product.material || '') + '</div></div>' +
        '<div class="qty muted small">' + (item.quantity || 1) + ' шт.</div>' +
        '<div><div>' + window.formatPrice(line) + '</div>' +
        '<button class="btn btn-ghost btn-sm" data-remove="' + window.escapeHtml(item.productId) + '">Удалить</button></div></div>';
    }).join('') + '<div class="total-row"><span>Итого</span><span>' + window.formatPrice(total) + '</span></div>';
  }

  function fillDetails(project, items, source) {
    document.getElementById('project-title').textContent = project.name;
    document.getElementById('project-meta').textContent =
      window.label('room', project.room) + ' · ' + window.label('style', project.style);
    document.getElementById('detail-room').textContent = window.label('room', project.room);
    document.getElementById('detail-style').textContent = window.label('style', project.style);
    document.getElementById('detail-photo').textContent = project.photoName || 'Не загружалось';
    document.getElementById('detail-count').textContent = items.length;
    document.getElementById('project-source').textContent = source || (projectId ? 'Проект сохранён' : 'Гостевой режим');
    renderPalette(palette);
    renderItems(items);

    document.getElementById('edit-name').value = project.name || '';
    document.getElementById('edit-room').value = project.room || 'living';
    document.getElementById('edit-style').value = project.style || 'scandinavian';
    document.getElementById('edit-palette').value = palette.slice(0, project.palette ? project.palette.length : palette.length).join(',') || (project.palette || []).join(',');
  }

  function loadRecommendations() {
    var payload = {
      palette: palette,
      style: currentProject.style || '',
      room: currentProject.room || '',
      category: 'all',
      onlyNew: true,
      chosenIds: chosenIds
    };
    return window.apiPost('/api/recommendations', payload).then(function (data) {
      document.getElementById('recommendations').innerHTML = data.products.map(function (p) {
        return window.renderProductCard(p);
      }).join('');
      document.getElementById('recommendations-empty').classList.toggle('hidden', data.products.length > 0);
    });
  }

  function reloadAfterItemChange() {
    if (projectId) {
      return window.apiGet('/api/projects/' + encodeURIComponent(projectId)).then(function (data) {
        currentProject = data.project;
        currentItems = data.project.items || [];
        chosenIds = currentItems.map(function (i) { return i.productId; });
        fillDetails(currentProject, currentItems, data.source);
        return loadRecommendations();
      });
    }
    var items = window.getGuestItems();
    chosenIds = items.map(function (i) { return i.productId; });
    currentItems = items.map(function (item) {
      var product = allProducts.filter(function (p) { return p.id === item.productId; })[0];
      return product ? { productId: item.productId, quantity: item.quantity, product: product } : null;
    }).filter(Boolean);
    fillDetails(currentProject, currentItems, 'Гостевой режим');
    return loadRecommendations();
  }

  function exportGuest() {
    var items = currentItems;
    var total = items.reduce(function (sum, item) { return sum + item.lineTotal; }, 0);
    var rows = items.map(function (item) {
      var image = String(item.product.image || '');
      if (image.charAt(0) === '/') image = window.location.origin + image;
      return '<tr><td><img src="' + window.escapeHtml(image) + '" alt=""></td>' +
        '<td>' + window.escapeHtml(item.product.name) + '</td><td>' + item.quantity + '</td><td>' +
        window.formatPrice(item.product.price * item.quantity) + '</td></tr>';
    }).join('');
    var html = '<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>' +
      window.escapeHtml(currentProject.name) + '</title><style>body{font-family:Arial;margin:40px}table{width:100%;border-collapse:collapse}' +
      'td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left}img{width:54px;height:54px;object-fit:cover}</style></head><body>' +
      '<button onclick="window.print()">Сохранить как PDF</button><h1>' + window.escapeHtml(currentProject.name) + '</h1>' +
      '<p>' + window.escapeHtml(window.label('room', currentProject.room)) + ' · ' +
      window.escapeHtml(window.label('style', currentProject.style)) + '</p><table><thead><tr><th>Фото</th><th>Товар</th><th>Кол-во</th><th>Сумма</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="4">Проект пуст</td></tr>') + '</tbody></table><h3>Итого: ' +
      window.formatPrice(total) + '</h3></body></html>';
    var url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank');
  }

  document.getElementById('project-items').addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-remove]') : null;
    if (!button) return;
    var productId = button.getAttribute('data-remove');
    var operation;
    if (projectId) operation = window.apiDelete('/api/projects/' + projectId + '/items/' + encodeURIComponent(productId));
    else { window.removeGuestItem(productId); operation = Promise.resolve(); }
    operation.then(reloadAfterItemChange).catch(function (err) { window.toast(err.message); });
  });

  document.getElementById('recommend-btn').addEventListener('click', function () {
    loadRecommendations().catch(function (err) { window.toast(err.message); });
  });

  document.getElementById('export-btn').addEventListener('click', function () {
    if (projectId) window.open('/export/' + encodeURIComponent(projectId), '_blank');
    else exportGuest();
  });

  document.getElementById('edit-btn').addEventListener('click', function () {
    window.openModal('edit-modal');
  });

  document.getElementById('edit-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var error = document.getElementById('edit-error');
    error.classList.add('hidden');
    var colors = document.getElementById('edit-palette').value.split(',')
      .map(function (c) { return c.trim(); })
      .filter(function (c) { return /^#[0-9a-f]{6}$/i.test(c); });
    var updated = {
      name: document.getElementById('edit-name').value,
      room: document.getElementById('edit-room').value,
      style: document.getElementById('edit-style').value,
      palette: colors
    };
    var operation;
    if (projectId) operation = window.apiPut('/api/projects/' + encodeURIComponent(projectId), updated);
    else {
      currentProject = Object.assign({}, currentProject, updated);
      palette = colors;
      operation = Promise.resolve();
    }
    operation.then(function () {
      window.closeModal('edit-modal');
      if (!projectId) {
        fillDetails(currentProject, currentItems, 'Гостевой режим');
        return loadRecommendations();
      }
      return reloadAfterItemChange();
    }).catch(function (err) {
      error.textContent = err.message;
      error.classList.remove('hidden');
    });
  });

  window.loadCurrentUser().then(function (data) {
    user = data;
    return window.apiGet('/api/catalog');
  }).then(function (catalog) {
    allProducts = catalog.products;
    if (!projectId) {
      var items = window.getGuestItems();
      currentProject = {
        name: 'Гостевой проект',
        room: window.getQuery('room') || 'living',
        style: window.getQuery('style') || 'scandinavian',
        palette: window.getPaletteFromQuery(),
        photoName: ''
      };
      palette = currentProject.palette.slice();
      chosenIds = items.map(function (i) { return i.productId; });
      currentItems = items.map(function (item) {
        var product = allProducts.filter(function (p) { return p.id === item.productId; })[0];
        return product ? { productId: item.productId, quantity: item.quantity, product: product, lineTotal: product.price * item.quantity } : null;
      }).filter(Boolean);
      fillDetails(currentProject, currentItems, 'Гостевой режим');
      return loadRecommendations();
    }
    return window.apiGet('/api/projects/' + encodeURIComponent(projectId)).then(function (data) {
      currentProject = data.project;
      currentItems = data.project.items || [];
      palette = (currentProject.palette || []).concat(currentProject.photoColors || []);
      chosenIds = currentItems.map(function (i) { return i.productId; });
      window.setActiveProjectId(projectId);
      fillDetails(currentProject, currentItems, data.source);
      return loadRecommendations();
    });
  }).catch(function (err) {
    document.getElementById('project-error').textContent = err.message;
    document.getElementById('project-error').classList.remove('hidden');
    document.getElementById('project-items').innerHTML = '<div class="empty">Не удалось загрузить проект.</div>';
  });
})();
