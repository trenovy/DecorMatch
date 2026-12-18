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
    paletteCaption: document.getElementById('palette-caption')
  };

  var state = {
    palette: window.getPaletteFromQuery(),
    style: window.getQuery('style') || 'all',
    room: window.getQuery('room') || 'all',
    recommended: window.getQuery('recommended') === '1'
  };

  els.style.value = state.style;
  els.room.value = state.room;

  if (state.palette.length) {
    els.paletteBar.classList.remove('hidden');
    state.palette.forEach(function (color) {
      var dot = document.createElement('span');
      dot.className = 'swatch';
      dot.style.background = color;
      dot.title = color;
      els.paletteDots.appendChild(dot);
    });
    els.paletteCaption.textContent = 'Учитываем цветов: ' + state.palette.length + ' из вашей фотографии';
  }

  function filters() {
    return {
      q: els.q.value.trim(),
      category: els.category.value,
      style: els.style.value,
      room: els.room.value
    };
  }

  function render(products) {
    els.products.innerHTML = products.map(function (p) {
      return window.renderProductCard(p);
    }).join('');
    els.empty.classList.toggle('hidden', products.length > 0);
    els.count.textContent = 'Найдено товаров: ' + products.length;
  }

  function load() {
    var f = filters();
    if (state.recommended) {
      return window.apiPost('/api/recommendations', {
        palette: state.palette,
        style: f.style === 'all' ? '' : f.style,
        room: f.room === 'all' ? '' : f.room,
        category: f.category,
        onlyNew: false,
        chosenIds: []
      }).then(function (data) {
        var list = data.products;
        if (f.q) {
          var q = f.q.toLowerCase();
          list = list.filter(function (p) {
            return String(p.name).toLowerCase().indexOf(q) >= 0 ||
              String(p.material || '').toLowerCase().indexOf(q) >= 0;
          });
        }
        render(list);
        els.count.textContent = 'Рекомендовано: ' + list.length + ' · всего источников: ' + data.total;
      });
    }
    return window.apiGet('/api/catalog', f).then(function (data) {
      render(data.products);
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

  document.getElementById('reset-btn').addEventListener('click', function () {
    els.q.value = '';
    els.category.value = 'all';
    els.style.value = 'all';
    els.room.value = 'all';
    state.palette = [];
    state.recommended = false;
    els.paletteBar.classList.add('hidden');
    load();
  });

  document.getElementById('recommend-btn').addEventListener('click', function () {
    if (!state.palette.length) {
      state.palette = ['#e9e3d5', '#c8a06c', '#b76b4a'];
      els.paletteDots.innerHTML = '';
      state.palette.forEach(function (color) {
        var dot = document.createElement('span');
        dot.className = 'swatch';
        dot.style.background = color;
        els.paletteDots.appendChild(dot);
      });
      els.paletteCaption.textContent = 'Используем палитру по умолчанию';
      els.paletteBar.classList.remove('hidden');
    }
    state.recommended = true;
    load();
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
