(function () {
  'use strict';

  window.renderChrome('catalog');

  var els = {
    q: document.getElementById('q'),
    category: document.getElementById('category'),
    style: document.getElementById('style'),
    room: document.getElementById('room'),
    project: document.getElementById('active-project'),
    products: document.getElementById('products'),
    empty: document.getElementById('empty'),
    count: document.getElementById('result-count'),
    paletteBar: document.getElementById('palette-bar'),
    paletteDots: document.getElementById('palette-dots'),
    paletteCaption: document.getElementById('palette-caption'),
    saveBar: document.getElementById('match-save-bar'),
    saveHint: document.getElementById('match-save-hint'),
    selectedCount: document.getElementById('match-selected-count'),
    saveName: document.getElementById('match-project-name'),
    saveRoom: document.getElementById('match-save-room'),
    saveStyle: document.getElementById('match-save-style'),
    saveButton: document.getElementById('match-save-btn'),
    saveError: document.getElementById('match-save-error'),
    showroomModal: document.getElementById('showroom-modal'),
    showroomCanvas: document.getElementById('showroom-canvas'),
    showroomCaption: document.getElementById('showroom-caption'),
    showroomMode: document.getElementById('showroom-mode')
  };

  var state = {
    palette: window.getPaletteFromQuery(),
    style: window.getQuery('style') || 'all',
    room: window.getQuery('room') || 'all',
    recommended: window.getQuery('recommended') === '1',
    photo: window.getQuery('photo') === '1',
    photoName: window.getQuery('photoName') || ''
  };

  var selectedIds = {};
  var lastProducts = [];
  var showroomViewer = null;

  els.style.value = state.style;
  els.room.value = state.room;
  els.saveRoom.value = state.room === 'all' ? 'living' : state.room;
  els.saveStyle.value = state.style === 'all' ? 'scandinavian' : state.style;

  if (state.palette.length) {
    els.paletteBar.classList.remove('hidden');
    state.palette.forEach(function (color) {
      var dot = document.createElement('span');
      dot.className = 'swatch';
      dot.style.background = color;
      dot.title = color;
      els.paletteDots.appendChild(dot);
    });
    els.paletteCaption.textContent = 'Учитываем цвета из вашей фотографии: ' + state.palette.length;
  }

  function filters() {
    return {
      q: els.q.value.trim(),
      category: els.category.value,
      style: els.style.value,
      room: els.room.value
    };
  }

  function showMessage(title, text, withLink) {
    els.products.innerHTML = '';
    els.empty.classList.remove('hidden');
    els.empty.innerHTML = '<h3>' + window.escapeHtml(title) + '</h3>' +
      '<p>' + window.escapeHtml(text) + '</p>' +
      (withLink ? '<a class="btn btn-primary mt-16" href="/index.html">Загрузить фото</a>' : '');
    els.count.textContent = '';
    els.saveBar.classList.add('hidden');
  }

  function render(products, selectable) {
    lastProducts = products.slice();
    els.empty.classList.add('hidden');
    els.empty.innerHTML = '';
    els.products.innerHTML = products.map(function (product) {
      return window.renderProductCard(product, {
        selectable: !!selectable,
        checked: !!selectedIds[product.id],
        show3d: true
      });
    }).join('');
    els.count.textContent = (selectable ? 'Рекомендовано декор-украшений: ' : 'Найдено товаров: ') + products.length;
  }

  function selectedCount() {
    return Object.keys(selectedIds).filter(function (id) { return !!selectedIds[id]; }).length;
  }

  /* ---------- 3D-витрина каталога ---------- */

  function withModels(products) {
    return products.map(function (product) {
      if (!product.model3d && window.Product3D) window.Product3D.decorateOne(product);
      return product;
    });
  }

  function destroyShowroom() {
    if (showroomViewer) {
      showroomViewer.destroy();
      showroomViewer = null;
    }
  }

  function openShowroom(productId) {
    var products = withModels(productId
      ? lastProducts.filter(function (product) { return product.id === productId; })
      : lastProducts);
    if (!products.length) {
      window.toast('Нет товаров для 3D-витрины');
      return;
    }
    var first = products[0];
    els.showroomCaption.textContent = productId
      ? first.name + ' · ' + (window.Product3D ? window.Product3D.label(first.model3d.kind) : '3D-модель')
      : products.length + ' карточек Лемана ПРО с реальными габаритами';
    els.showroomMode.textContent = 'Вид изнутри';
    window.openModal('showroom-modal');
    window.requestAnimationFrame(function () {
      if (!els.showroomModal.classList.contains('open')) return;
      destroyShowroom();
      if (!window.Room3D || !window.Room3D.mountShowroom) {
        window.toast('3D-витрина временно недоступна');
        return;
      }
      showroomViewer = window.Room3D.mountShowroom(els.showroomCanvas, { products: products });
    });
  }

  document.getElementById('showroom-btn').addEventListener('click', function () { openShowroom(); });

  els.products.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-view-3d]') : null;
    if (!button) return;
    event.preventDefault();
    openShowroom(button.getAttribute('data-view-3d'));
  });

  els.showroomMode.addEventListener('click', function () {
    if (!showroomViewer) return;
    var next = showroomViewer.getMode() === 'orbit' ? 'inside' : 'orbit';
    showroomViewer.setMode(next);
    els.showroomMode.textContent = next === 'orbit' ? 'Вид изнутри' : 'Вид снаружи';
  });

  document.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-close-modal]') : null;
    if (target && target.getAttribute('data-close-modal') === 'showroom-modal') destroyShowroom();
  });

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && els.showroomModal.classList.contains('open')) destroyShowroom();
  });

  function updateSaveState() {
    var count = selectedCount();
    els.selectedCount.textContent = 'Выбрано: ' + count;
    els.saveButton.disabled = count === 0;
    els.saveHint.textContent = count
      ? 'Проект с ' + count + ' товарами будет создан, а товары появятся в корзине.'
      : 'Отметьте хотя бы один товар для сохранения.';
    els.saveError.textContent = '';
  }

  function applyToRecommended(list) {
    var f = filters();
    if (f.q) {
      var q = f.q.toLowerCase();
      list = list.filter(function (p) {
        return [p.name, p.material, p.description, p.colorName, (p.tags || []).join(' ')]
          .join(' ').toLowerCase().indexOf(q) >= 0;
      });
    }
    lastProducts = list;
    selectedIds = {};
    list.slice(0, 8).forEach(function (product) { selectedIds[product.id] = true; });
    render(list, true);
    els.saveBar.classList.remove('hidden');
    els.saveError.textContent = '';
    updateSaveState();
  }

  function load() {
    var f = filters();
    if (state.recommended) {
      if (!state.photo || !state.palette.length) {
        showMessage('Нужно фото помещения',
          'Подбор декора работает только по загруженной фотографии. Загрузите фото на главной странице.', true);
        return Promise.resolve();
      }
      els.category.value = 'decor';
      return window.apiPost('/api/recommendations', {
        palette: state.palette,
        style: f.style === 'all' ? '' : f.style,
        room: f.room === 'all' ? '' : f.room,
        category: 'decor',
        decorOnly: true,
        photo: true,
        onlyNew: false,
        chosenIds: []
      }).then(function (data) {
        applyToRecommended(data.products || []);
      }).catch(function (err) {
        showMessage('Не удалось подобрать декор', err.message, false);
      });
    }
    els.saveBar.classList.add('hidden');
    return window.apiGet('/api/catalog', f).then(function (data) {
      render(data.products, false);
      window.renderCatalogStatus(document.getElementById('source-status'));
    });
  }

  [els.q, els.category, els.style, els.room].forEach(function (el) {
    var eventName = el.tagName === 'INPUT' ? 'input' : 'change';
    var timer;
    el.addEventListener(eventName, function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        load().catch(function (err) { window.toast(err.message); });
      }, el.tagName === 'INPUT' ? 260 : 0);
    });
  });

  els.products.addEventListener('change', function (event) {
    var checkbox = event.target.closest ? event.target.closest('[data-match-select]') : null;
    if (!checkbox) return;
    selectedIds[checkbox.getAttribute('data-match-select')] = checkbox.checked;
    updateSaveState();
  });

  document.getElementById('reset-btn').addEventListener('click', function () {
    els.q.value = '';
    els.category.value = 'all';
    els.style.value = 'all';
    els.room.value = 'all';
    state.palette = [];
    state.recommended = false;
    state.photo = false;
    state.photoName = '';
    els.paletteBar.classList.add('hidden');
    els.paletteDots.innerHTML = '';
    els.saveBar.classList.add('hidden');
    load();
  });

  document.getElementById('recommend-btn').addEventListener('click', function () {
    if (!state.photo || !state.palette.length) {
      showMessage('Нужно фото помещения',
        'Подбор декора работает только по загруженной фотографии. Загрузите фото на главной странице.', true);
      window.toast('Сначала загрузите фото комнаты');
      return;
    }
    state.recommended = true;
    load();
  });

  els.saveButton.addEventListener('click', function () {
    var ids = Object.keys(selectedIds).filter(function (id) { return !!selectedIds[id]; });
    if (!ids.length) {
      els.saveError.textContent = 'Отметьте хотя бы один товар';
      return;
    }
    var map = {};
    lastProducts.forEach(function (product) { map[product.id] = product; });
    var items = ids.filter(function (id) { return !!map[id]; }).map(function (id) {
      return { productId: id, quantity: 1 };
    });
    els.saveButton.disabled = true;

    window.loadCurrentUser().then(function (user) {
      if (!user) {
        items.forEach(function (item) { window.addGuestItem(item.productId, item.quantity); });
        window.location.href = '/cart.html';
        return null;
      }
      var name = els.saveName.value.trim() ||
        (window.ROOM_LABELS[els.saveRoom.value] || 'Комната') + ': декор по фото';
      return window.apiPost('/api/projects', {
        name: name,
        room: els.saveRoom.value,
        style: els.saveStyle.value,
        palette: state.palette,
        photoName: state.photoName,
        photoColors: state.palette,
        items: items
      }).then(function (data) {
        window.setActiveProjectId(data.project.id);
        window.location.href = '/cart.html';
      });
    }).catch(function (err) {
      els.saveError.textContent = err.message;
      els.saveButton.disabled = false;
    });
  });

  els.project.addEventListener('change', function () {
    window.setActiveProjectId(els.project.value);
    window.toast(els.project.value ? 'Выбран проект для добавления товаров' : 'Товары добавляются в гостевой список');
  });

  window.loadCurrentUser().then(function (user) {
    if (!user) return;
    return window.apiGet('/api/projects').then(function (data) {
      data.projects.forEach(function (project) {
        var option = document.createElement('option');
        option.value = project.id;
        option.textContent = project.name;
        els.project.appendChild(option);
      });
      var active = window.getActiveProjectId();
      if (active) els.project.value = active;
    });
  }).then(function () {
    return load();
  }).catch(function (err) {
    window.toast(err.message);
    load();
  });

  window.renderCatalogStatus(document.getElementById('source-status'));
})();
