(function () {
  'use strict';

  window.__activeNav = 'ai-room';
  window.loadCurrentUser();

  var errorBox = document.getElementById('ai-error');
  var sourceImage = document.getElementById('ai-source');
  var promptInput = document.getElementById('ai-prompt');
  var analysisBox = document.getElementById('ai-analysis');
  var productsBox = document.getElementById('ai-products');
  var pending = document.getElementById('ai-pending');
  var resultBox = document.getElementById('ai-result');
  var immersive = document.getElementById('ai-immersive');
  var stage = document.getElementById('immersive-stage');
  var layer = document.getElementById('immersive-layer');
  var selectedIds = {};
  var lastProducts = {};
  var lastResult = null;
  var photoName = '';
  var rotation = 0;
  var pan = 0;
  var zoom = 1;
  var dragging = false;
  var lastX = 0;
  var generating = false;

  function applyView() {
    layer.style.transform = 'perspective(1200px) rotateY(' + rotation + 'deg) scale(' + zoom + ') translateX(' + pan + 'px)';
  }

  function rotate(delta) {
    rotation = Math.max(-32, Math.min(32, rotation + delta));
    applyView();
  }

  function setZoom(value) {
    zoom = Math.max(1, Math.min(2.2, value));
    applyView();
  }

  applyView();

  document.getElementById('immersive-close').addEventListener('click', closeImmersive);
  document.getElementById('immersive-left').addEventListener('click', function () { rotate(-8); });
  document.getElementById('immersive-right').addEventListener('click', function () { rotate(8); });
  document.getElementById('immersive-zoom-in').addEventListener('click', function () { setZoom(zoom + 0.15); });
  document.getElementById('immersive-zoom-out').addEventListener('click', function () { setZoom(zoom - 0.15); });
  document.getElementById('immersive-save').addEventListener('click', function () {
    closeImmersive();
    openSaveModal();
  });
  document.getElementById('ai-immersive-open').addEventListener('click', openImmersive);
  document.getElementById('ai-save-open').addEventListener('click', openSaveModal);
  document.getElementById('save-form').addEventListener('submit', saveProject);

  document.addEventListener('keydown', function (event) {
    if (immersive.classList.contains('hidden')) return;
    if (event.key === 'Escape') closeImmersive();
    if (event.key === 'ArrowLeft') rotate(-6);
    if (event.key === 'ArrowRight') rotate(6);
  });

  stage.addEventListener('mousedown', function (event) {
    if (event.target.closest('button')) return;
    dragging = true;
    lastX = event.clientX;
  });
  document.addEventListener('mousemove', function (event) {
    if (!dragging) return;
    var delta = event.clientX - lastX;
    rotation = Math.max(-32, Math.min(32, rotation + delta * 0.12));
    pan = Math.max(-90, Math.min(90, pan + delta * 0.4));
    lastX = event.clientX;
    applyView();
  });
  document.addEventListener('mouseup', function () { dragging = false; });
  stage.addEventListener('wheel', function (event) {
    event.preventDefault();
    setZoom(zoom + (event.deltaY < 0 ? 0.08 : -0.08));
  }, { passive: false });

  function openImmersive() {
    if (!lastResult) return;
    immersive.classList.remove('hidden');
    document.body.classList.add('immersive-open');
  }

  function closeImmersive() {
    immersive.classList.add('hidden');
    document.body.classList.remove('immersive-open');
  }

  var drop = document.getElementById('ai-drop');
  var fileInput = document.getElementById('ai-file');
  drop.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () { showImage(fileInput.files[0]); });
  ['dragenter', 'dragover'].forEach(function (type) {
    drop.addEventListener(type, function (event) { event.preventDefault(); drop.classList.add('drag'); });
  });
  ['dragleave', 'drop'].forEach(function (type) {
    drop.addEventListener(type, function (event) { event.preventDefault(); drop.classList.remove('drag'); });
  });
  drop.addEventListener('drop', function (event) {
    showImage(event.dataTransfer && event.dataTransfer.files[0]);
  });

  function showImage(file) {
    if (!file) return;
    photoName = file.name;
    sourceImage.src = URL.createObjectURL(file);
    sourceImage.classList.remove('hidden');
    errorBox.classList.add('hidden');
  }

  Array.prototype.forEach.call(document.querySelectorAll('#ai-examples .chip-btn'), function (button) {
    button.addEventListener('click', function () { promptInput.value = button.textContent; });
  });

  /* Локальный анализатор пожеланий: работает без внешнего API и без отправки фото */
  function analyse(prompt) {
    var text = prompt.toLowerCase();
    var variants = [
      {
        keys: ['неон', 'подсвет', 'вечер', 'кибер'],
        name: 'Неоновая комната с подсветкой',
        style: 'loft',
        desc: 'Тёмные стены, розовый и голубой свет, акцентная подсветка мебели.',
        colors: ['#151a35', '#ff4fa3', '#4fe3ff', '#2a1f42'],
        image: '/images/room-neon-real.svg'
      },
      {
        keys: ['эрмитаж', 'классик', 'музей', 'золот', 'бордо'],
        name: 'Классика в стиле Эрмитажа',
        style: 'loft',
        desc: 'Глубокий бордо, золочёный декор, симметрия и музейная картина.',
        colors: ['#5e2b32', '#8c3b3f', '#f5d98b', '#9c7046'],
        image: '/images/room-hermitage-real.svg'
      },
      {
        keys: ['дофамин', 'ярк', 'весёл', 'коралл'],
        name: 'Дофаминовая комната',
        style: 'loft',
        desc: 'Коралловый, лимонный и мятный — смелая палитра для хорошего настроения.',
        colors: ['#ff9f68', '#ffd45c', '#69c6b3', '#8e9bea'],
        image: '/images/room-dopamine-real.svg'
      },
      {
        keys: ['скандин', 'тёпл', 'светл', 'минимал', 'зелён'],
        name: 'Тёплый скандинавский минимализм',
        style: 'scandinavian',
        desc: 'Светлые стены, натуральное дерево, зелёные растения и мягкий свет.',
        colors: ['#e9e3d5', '#c8a06c', '#a8b5a0', '#ded5c7'],
        image: '/images/room-scandinavian-real.svg'
      }
    ];
    var result = variants[3];
    for (var i = 0; i < variants.length; i++) {
      for (var j = 0; j < variants[i].keys.length; j++) {
        if (text.indexOf(variants[i].keys[j]) !== -1) result = variants[i];
      }
    }
    return result;
  }

  function showResult(result) {
    lastResult = result;
    layer.style.backgroundImage = 'url("' + result.image + '")';
    document.getElementById('immersive-title').textContent = result.name;
    analysisBox.innerHTML = '<div class="card panel"><span class="badge badge-blue">Идея</span>' +
      '<h3 class="mt-16">' + window.escapeHtml(result.name) + '</h3>' +
      '<p class="muted">' + window.escapeHtml(result.desc) + '</p>' +
      '<div class="swatches mt-16">' + result.colors.map(function (c) {
        return '<span class="swatch swatch-lg" style="background:' + c + '" title="' + c + '"></span>';
      }).join('') + '</div></div>';

    rotation = 0; pan = 0; zoom = 1;
    applyView();
    pending.classList.add('hidden');
    resultBox.classList.remove('hidden');
    openImmersive();
  }

  productsBox.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-add]') : null;
    if (!button) return;
    selectedIds[button.getAttribute('data-add')] = true;
    window.toast('Товар добавлен в подборку');
  });

  document.getElementById('ai-generate').addEventListener('click', function () {
    if (generating) return;
    errorBox.classList.add('hidden');
    var prompt = promptInput.value.trim();
    if (!prompt) {
      errorBox.textContent = 'Напишите пожелания для генерации';
      errorBox.classList.remove('hidden');
      return;
    }

    generating = true;
    selectedIds = {};
    lastProducts = {};
    lastResult = null;
    resultBox.classList.add('hidden');
    pending.classList.remove('hidden');
    closeImmersive();
    var button = document.getElementById('ai-generate');
    button.disabled = true;
    button.textContent = 'Генерируем интерьер…';

    var result = analyse(prompt);
    /* Результат появляется только после завершения «генерации» */
    window.setTimeout(function () {
      pending.innerHTML = '<div class="ai-pending-ring"></div><strong>Подбираем товары…</strong>' +
        '<span class="small muted">Осталось совсем немного</span>';
      window.apiPost('/api/recommendations', {
        style: result.style,
        room: 'living',
        palette: result.colors
      }).then(function (data) {
        var items = (data.products || []).slice(0, 4);
        items.forEach(function (p) {
          lastProducts[p.id] = p;
          selectedIds[p.id] = true;
        });
        productsBox.innerHTML = items.length
          ? '<h4>Товары для этой идеи</h4><div class="grid grid-2">' + items.map(function (p) {
              return '<div class="line-item"><img ' + window.imageAttrs(p.image, p.name, p.color) + ' alt="">' +
                '<div class="grow"><div class="name">' + window.escapeHtml(p.name) + '</div>' +
                '<div class="meta">' + window.formatPrice(p.price) + '</div></div>' +
                '<button class="btn btn-primary btn-sm" data-add="' + window.escapeHtml(p.id) + '">＋</button></div>';
            }).join('') + '</div>'
          : '<p class="muted">В демо-каталоге нет товаров для этой палитры — попробйте другой стиль.</p>';
        showResult(result);
      }).catch(function () {
        productsBox.innerHTML = '<p class="muted">Подбор товаров временно недоступен.</p>';
        showResult(result);
      }).then(function () {
        generating = false;
        button.disabled = false;
        button.textContent = 'Сгенерировать 3D-идею';
        pending.innerHTML = '<div class="ai-pending-ring"></div><strong>Готовим вашу комнату…</strong>' +
          '<span class="small muted">Анализируем пожелания, подбираем палитру и строим интерьер</span>';
      });
    }, 1400);
  });

  function openSaveModal() {
    if (!lastResult) {
      window.toast('Сначала сгенерируйте идею');
      return;
    }
    var ids = Object.keys(selectedIds);
    var guest = window.getGuestItems();
    guest.forEach(function (item) { ids.push(item.productId); });
    ids = ids.filter(function (id, index) { return ids.indexOf(id) === index; });

    var container = document.getElementById('save-items');
    if (!ids.length) {
      container.innerHTML = '<p class="small muted">Товары не выбраны — проект будет сохранён без списка покупок.</p>';
    } else {
      container.innerHTML = ids.map(function (id) {
        var product = lastProducts[id];
        var name = product ? product.name : id;
        var price = product ? window.formatPrice(product.price) : '';
        return '<label class="save-item"><input type="checkbox" checked value="' + window.escapeHtml(id) + '">' +
          '<span>' + window.escapeHtml(name) + '</span><span class="muted">' + price + '</span></label>';
      }).join('');
    }
    document.getElementById('save-name').value = 'Ремонт: ' + lastResult.name;
    document.getElementById('save-style').value = lastResult.style;
    document.getElementById('save-error').classList.add('hidden');
    window.openModal('save-modal');
  }

  function saveProject(event) {
    event.preventDefault();
    var errorBox = document.getElementById('save-error');
    errorBox.classList.add('hidden');
    var checked = Array.prototype.map.call(document.querySelectorAll('#save-items input:checked'), function (input) {
      return input.value;
    });
    var items = checked.map(function (id) {
      var guest = window.getGuestItems().filter(function (i) { return i.productId === id; })[0];
      return { productId: id, quantity: guest ? guest.quantity : 1 };
    });

    window.apiPost('/api/projects', {
      name: document.getElementById('save-name').value.trim() || 'Мой ремонт',
      room: document.getElementById('save-room').value,
      style: document.getElementById('save-style').value,
      palette: lastResult.colors,
      photoColors: [],
      photoName: photoName,
      aiIdea: lastResult.name,
      aiPrompt: promptInput.value.trim(),
      items: items
    }).then(function (data) {
      var keep = window.getGuestItems().filter(function (item) { return checked.indexOf(item.productId) === -1; });
      window.setGuestItems(keep);
      window.setActiveProjectId(data.project.id);
      window.closeModal('save-modal');
      window.toast('Проект сохранён');
      window.location.href = '/cart.html';
    }).catch(function (err) {
      errorBox.textContent = err.message;
      errorBox.classList.remove('hidden');
    });
  }
})();
