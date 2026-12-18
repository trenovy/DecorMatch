(function () {
  'use strict';

  window.renderChrome('ai-room');

  var scene = document.getElementById('scene-inner');
  var errorBox = document.getElementById('ai-error');
  var sourceImage = document.getElementById('ai-source');
  var promptInput = document.getElementById('ai-prompt');
  var analysisBox = document.getElementById('ai-analysis');
  var productsBox = document.getElementById('ai-products');
  var rotation = -24;
  var tilt = -4;
  var dragging = false;
  var lastX = 0;
  var lastY = 0;

  function applyRotation() {
    scene.style.transform = 'rotateX(' + tilt + 'deg) rotateY(' + rotation + 'deg)';
  }

  function rotate(delta) {
    rotation += delta;
    applyRotation();
  }

  document.getElementById('ai-rotate-left').addEventListener('click', function () { rotate(-20); });
  document.getElementById('ai-rotate-right').addEventListener('click', function () { rotate(20); });
  document.getElementById('ai-reset').addEventListener('click', function () {
    rotation = -24; tilt = -4; applyRotation();
  });

  scene.parentElement.addEventListener('mousedown', function (event) {
    dragging = true;
    lastX = event.clientX;
    lastY = event.clientY;
  });
  document.addEventListener('mousemove', function (event) {
    if (!dragging) return;
    rotation += (event.clientX - lastX) * 0.5;
    tilt = Math.max(-20, Math.min(20, tilt - (event.clientY - lastY) * 0.25));
    lastX = event.clientX;
    lastY = event.clientY;
    applyRotation();
  });
  document.addEventListener('mouseup', function () { dragging = false; });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowLeft') rotate(-10);
    if (event.key === 'ArrowRight') rotate(10);
  });
  applyRotation();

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
    sourceImage.src = URL.createObjectURL(file);
    sourceImage.classList.remove('hidden');
    errorBox.classList.add('hidden');
  }

  Array.prototype.forEach.call(document.querySelectorAll('#ai-examples .chip-btn'), function (button) {
    button.addEventListener('click', function () {
      promptInput.value = button.textContent;
    });
  });

  /* Локальный «нейросетевой» анализ: без сервера и без отправки фото */
  function analyse(prompt) {
    var text = prompt.toLowerCase();
    var variants = [
      {
        keys: ['неон', 'подсвет', 'вечер', 'кибер'],
        name: 'Неоновая комната с подсветкой',
        style: 'neon',
        desc: 'Тёмные стены, розовый и голубой свет, акцентная подсветка мебели.',
        colors: ['#151a35', '#ff4fa3', '#4fe3ff', '#ffd166']
      },
      {
        keys: ['эрмитаж', 'классик', 'музей', 'золот', 'бордо'],
        name: 'Классика в стиле Эрмитажа',
        style: 'classic',
        desc: 'Глубокий бордо, золочёный декор, симметрия и музейная картина.',
        colors: ['#5e2b32', '#8c3b3f', '#f5d98b', '#24445a']
      },
      {
        keys: ['дофамин', 'ярк', 'весёл', 'коралл'],
        name: 'Дофаминовая комната',
        style: 'dopamine',
        desc: 'Коралловый, лимонный и мятный — смелая палитра для хорошего настроения.',
        colors: ['#ff9f68', '#ffd45c', '#69c6b3', '#8e9bea']
      },
      {
        keys: ['скандин', 'тёпл', 'светл', 'минимал', 'зелён'],
        name: 'Тёплый скандинавский минимализм',
        style: 'scandinavian',
        desc: 'Светлые стены, натуральное дерево, зелёные растения и мягкий свет.',
        colors: ['#e9e3d5', '#c8a06c', '#a8b5a0', '#ded5c7']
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

  function renderScene(result) {
    var root = scene;
    root.setAttribute('data-style', result.style);
    root.style.setProperty('--wall', result.colors[0]);
    root.style.setProperty('--accent', result.colors[1]);
    root.style.setProperty('--accent-2', result.colors[2]);
    root.style.setProperty('--floor', result.colors[3]);
  }

  document.getElementById('ai-generate').addEventListener('click', function () {
    errorBox.classList.add('hidden');
    var prompt = promptInput.value.trim();
    if (!sourceImage.classList.contains('hidden') && !prompt) {
      errorBox.textContent = 'Опишите, что хотите изменить в комнате';
      errorBox.classList.remove('hidden');
      return;
    }
    if (!prompt) {
      errorBox.textContent = 'Напишите пожелания для генерации';
      errorBox.classList.remove('hidden');
      return;
    }

    var result = analyse(prompt);
    renderScene(result);
    analysisBox.innerHTML = '<div class="card panel"><span class="badge badge-blue">Идея</span>' +
      '<h3 class="mt-16">' + window.escapeHtml(result.name) + '</h3>' +
      '<p class="muted">' + window.escapeHtml(result.desc) + '</p>' +
      '<div class="swatches mt-16">' + result.colors.map(function (c) {
        return '<span class="swatch swatch-lg" style="background:' + c + '" title="' + c + '"></span>';
      }).join('') + '</div></div>';

    productsBox.innerHTML = '<div class="small muted">Подбираем товары под эту палитру…</div>';
    window.apiPost('/api/recommendations', {
      style: result.style === 'classic' ? 'loft' : result.style,
      room: 'living',
      palette: result.colors
    }).then(function (data) {
      var items = (data.products || []).slice(0, 4);
      productsBox.innerHTML = items.length
        ? '<h4>Товары для этой идеи</h4><div class="grid grid-2">' + items.map(function (p) {
            return '<div class="line-item"><img ' + window.imageAttrs(p.image, p.name, p.color) + ' alt="">' +
              '<div class="grow"><div class="name">' + window.escapeHtml(p.name) + '</div>' +
              '<div class="meta">' + window.formatPrice(p.price) + '</div></div>' +
              '<button class="btn btn-primary btn-sm" data-add="' + window.escapeHtml(p.id) + '">＋</button></div>';
          }).join('') + '</div><div class="inline mt-16"><a class="btn btn-outline btn-sm" href="/catalog.html">Все товары</a>' +
          '<a class="btn btn-ghost btn-sm" href="/projects.html">Мои проекты</a></div>'
        : '<p class="muted">В демо-каталоге нет товаров для этой палитры — попробйте другой стиль.</p>';
    }).catch(function () {
      productsBox.innerHTML = '<p class="muted">Подбор товаров временно недоступен.</p>';
    });

    window.toast('3D-идея готова — поверните комнату');
  });
})();
