(function () {
  'use strict';

  window.renderChrome('');

  var statusBox = document.getElementById('admin-status');
  var table = document.getElementById('admin-products');
  var statsBox = document.getElementById('stats');
  var modalTitle = document.getElementById('product-modal-title');
  var errorBox = document.getElementById('product-error');
  var form = document.getElementById('product-form');
  var products = [];

  function sourceLabel(source) {
    if (source === 'lemanapro') return '<span class="badge badge-blue">Лемана ПРО</span>';
    if (String(source || '').indexOf('plugin:') === 0) return '<span class="badge badge-accent">Плагин</span>';
    if (source === 'admin') return '<span class="badge badge-green">Своё</span>';
    return '<span class="badge">Демо</span>';
  }

  function renderStats(stats, source) {
    var cards = [
      { title: 'Всего товаров', value: stats.all, note: 'Источник: ' + (source === 'lemanapro' ? 'B2B API' : 'демо-каталог') },
      { title: 'Отделка', value: stats.materials, note: 'Обои, краска, пол' },
      { title: 'Мебель', value: stats.furniture, note: 'Диваны, столы, кровати' },
      { title: 'Декор', value: stats.decor, note: 'Вазы, текстиль, свет' }
    ];
    statsBox.innerHTML = cards.map(function (card) {
      return '<div class="card panel"><div class="muted small">' + card.title + '</div>' +
        '<div style="font-size:34px;font-weight:800;margin:6px 0">' + card.value + '</div>' +
        '<div class="small muted">' + card.note + '</div></div>';
    }).join('');
  }

  function renderTable(list) {
    table.innerHTML = list.map(function (p) {
      var styles = (p.styles || []).map(function (s) {
        return '<span class="chip">' + window.escapeHtml(window.label('style', s)) + '</span>';
      }).join('');
      var editable = p.source === 'admin';
      return '<tr><td><img ' + window.imageAttrs(p.image, p.name) + ' alt=""></td>' +
        '<td><strong>' + window.escapeHtml(p.name) + '</strong><div class="small muted">' +
        window.escapeHtml(p.categoryName || '') + '</div></td>' +
        '<td>' + window.escapeHtml(window.label('category', p.category)) + '</td>' +
        '<td><div class="chips">' + styles + '</div></td>' +
        '<td><span class="swatch" style="background:' + window.escapeHtml(p.color) + '"></span> ' +
        window.escapeHtml(p.colorName || '') + '</td>' +
        '<td>' + window.formatPrice(p.price) + '</td><td>' + sourceLabel(p.source) + '</td>' +
        '<td><div class="inline">' +
        (editable ? '<button class="btn btn-outline btn-sm" data-edit="' + window.escapeHtml(p.id) + '">Изменить</button>' : '') +
        '<button class="btn btn-ghost btn-sm" data-delete="' + window.escapeHtml(p.id) + '">Удалить</button></div></td></tr>';
    }).join('') || '<tr><td colspan="8" class="muted">Товары не найдены</td></tr>';
  }

  function load() {
    return Promise.all([
      window.apiGet('/api/catalog/stats'),
      window.apiGet('/api/catalog'),
      window.apiGet('/api/catalog/status')
    ]).then(function (results) {
      renderStats(results[0].stats, results[0].source);
      products = results[1].products;
      renderTable(products);
      statusBox.textContent = results[2].message;
    });
  }

  function openForm(product) {
    errorBox.classList.add('hidden');
    form.reset();
    document.getElementById('product-id').value = product ? product.id : '';
    modalTitle.textContent = product ? 'Редактировать товар' : 'Новый товар';
    if (!product) {
      document.getElementById('p-color').value = '#b76b4a';
      document.getElementById('p-price').value = '0';
      return;
    }
    document.getElementById('p-name').value = product.name || '';
    document.getElementById('p-category').value = product.category || 'decor';
    document.getElementById('p-price').value = product.price || 0;
    document.getElementById('p-color').value = product.color || '#b76b4a';
    document.getElementById('p-color-name').value = product.colorName || '';
    document.getElementById('p-material').value = product.material || '';
    document.getElementById('p-image').value = product.image || '';
    document.getElementById('p-url').value = product.url || '';
    document.getElementById('p-tags').value = (product.tags || []).join(', ');
    Array.prototype.forEach.call(document.querySelectorAll('#p-styles input'), function (input) {
      input.checked = (product.styles || []).indexOf(input.value) >= 0;
    });
    window.openModal('product-modal');
  }

  document.getElementById('add-btn').addEventListener('click', function () { openForm(null); });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    errorBox.classList.add('hidden');
    var id = document.getElementById('product-id').value;
    var styles = Array.prototype.map.call(document.querySelectorAll('#p-styles input:checked'), function (i) { return i.value; });
    if (!styles.length) {
      errorBox.textContent = 'Выберите хотя бы один стиль';
      errorBox.classList.remove('hidden');
      return;
    }
    var payload = {
      name: document.getElementById('p-name').value,
      category: document.getElementById('p-category').value,
      price: Number(document.getElementById('p-price').value) || 0,
      color: document.getElementById('p-color').value,
      colorName: document.getElementById('p-color-name').value,
      material: document.getElementById('p-material').value,
      styles: styles,
      image: document.getElementById('p-image').value,
      url: document.getElementById('p-url').value,
      tags: document.getElementById('p-tags').value.split(',').map(function (t) { return t.trim(); }).filter(Boolean)
    };
    var operation = id ? window.apiPut('/api/catalog/' + encodeURIComponent(id), payload)
                       : window.apiPost('/api/catalog', payload);
    operation.then(function () {
      window.closeModal('product-modal');
      window.toast(id ? 'Товар обновлён' : 'Товар добавлен');
      return load();
    }).catch(function (err) {
      errorBox.textContent = err.message;
      errorBox.classList.remove('hidden');
    });
  });

  table.addEventListener('click', function (event) {
    var edit = event.target.closest ? event.target.closest('[data-edit]') : null;
    var remove = event.target.closest ? event.target.closest('[data-delete]') : null;
    if (edit) {
      var product = products.filter(function (p) { return p.id === edit.getAttribute('data-edit'); })[0];
      if (product) openForm(product);
    }
    if (remove) {
      if (!window.confirm('Удалить товар из каталога?')) return;
      window.apiDelete('/api/catalog/' + encodeURIComponent(remove.getAttribute('data-delete'))).then(function () {
        window.toast('Товар удалён');
        load();
      }).catch(function (err) { window.toast(err.message); });
    }
  });

  document.getElementById('refresh-btn').addEventListener('click', function () {
    statusBox.textContent = 'Обновляем каталог из B2B API…';
    window.apiPost('/api/catalog/refresh').then(function (data) {
      window.toast(data.message);
      return load();
    }).catch(function (err) {
      statusBox.textContent = err.message;
      window.toast(err.message);
    });
  });

  window.loadCurrentUser().then(function (user) {
    if (!user || user.role !== 'admin') {
      statusBox.innerHTML = 'Доступ только для администратора. <a href="/login.html?next=/admin.html">Войти</a>';
      return null;
    }
    return load();
  });
})();
