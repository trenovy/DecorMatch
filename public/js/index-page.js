(function () {
  'use strict';

  window.renderChrome('index');

  var presets = [
    { name: 'Скандинавский свет', colors: ['#e9e3d5', '#c8a06c', '#ded5c7', '#a8b5a0'] },
    { name: 'Тёплая терракота', colors: ['#b76b4a', '#d8c9b2', '#e9dfcc', '#8b6747'] },
    { name: 'Лофт и графит', colors: ['#353535', '#8f9297', '#7a5c43', '#c5a059'] },
    { name: 'Свежая зелень', colors: ['#a8b5a0', '#e9e3d5', '#5b7f55', '#d9e4d6'] }
  ];

  function guestHero() {
    return '<div class="hero-grid"><div>' +
      '<span class="eyebrow">Дизайн по вашей палитре</span>' +
      '<h1>Декор, который<br>подходит к вашей комнате</h1>' +
      '<p class="lead">DecorMatch помогает подобрать декор-украшения по фотографии помещения: вазы, светильники, часы, картины и зеркала. Проекты, список покупок и 3D-планирование по размерам комнаты — в личном кабинете.</p>' +
      '<div class="hero-points"><span><i class="dot"></i> Анализ фото в браузере</span>' +
      '<span><i class="dot"></i> 3D-чертёж по размерам комнаты</span><span><i class="dot"></i> Проекты и экспорт в PDF</span></div>' +
      '<div class="inline mt-32"><a class="btn btn-primary" href="/login.html">Войти в систему</a></div>' +
      '</div><div class="card panel-lg"><h3>Как это работает</h3>' +
      '<div class="stack mt-16">' +
      '<div class="inline"><span class="badge badge-accent">01</span><span class="muted">Загрузите фото комнаты</span></div>' +
      '<div class="inline"><span class="badge badge-accent">02</span><span class="muted">Подберите товары или задайте чертёж комнаты</span></div>' +
      '<div class="inline"><span class="badge badge-accent">03</span><span class="muted">Сохраните проект и список покупок</span></div>' +
      '</div><div class="swatches mt-24">' +
      ['#e9e3d5', '#b76b4a', '#a8b5a0', '#353535'].map(function (c) {
        return '<span class="swatch swatch-lg" style="background:' + c + '"></span>';
      }).join('') + '</div></div></div>';
  }

  function memberHero(user) {
    return '<div class="hero-grid"><div>' +
      '<span class="eyebrow">С возвращением</span>' +
      '<h1>Здравствуйте,<br>' + window.escapeHtml(user.name) + '</h1>' +
      '<p class="lead">Выберите, что сделать сегодня: подобрать декор под фотографию или задать размеры комнаты и посмотреть 3D-идею ремонта.</p>' +
      '<div class="inline mt-32"><a class="btn btn-primary" href="#member-only">Выбрать сценарий</a>' +
      '<a class="btn btn-outline" href="/cabinet.html">Личный кабинет</a></div>' +
      '</div><div class="card panel-lg"><h3>Быстрый доступ</h3>' +
      '<div class="stack mt-16">' +
      '<a class="btn btn-outline" href="/catalog.html">Открыть каталог</a>' +
      '<a class="btn btn-outline" href="/projects.html">Мои проекты</a>' +
      '<a class="btn btn-outline" href="/cart.html">Корзина</a>' +
      '</div><p class="hint mt-16">Роль: ' + window.escapeHtml(window.ROLE_LABELS[user.role] || user.role) + '</p></div></div>';
  }

  function initCarousel() {
    var track = document.getElementById('carousel-track');
    var dotsBox = document.getElementById('carousel-dots');
    var total = track.children.length;
    var index = 0;

    for (var i = 0; i < total; i++) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('data-index', i);
      dot.setAttribute('aria-label', 'Слайд ' + (i + 1));
      dotsBox.appendChild(dot);
    }

    function show(next) {
      index = (next + total) % total;
      track.style.transform = 'translateX(-' + (index * 100) + '%)';
      Array.prototype.forEach.call(dotsBox.children, function (dot, i) {
        dot.classList.toggle('active', i === index);
      });
    }

    document.getElementById('carousel-prev').addEventListener('click', function () { show(index - 1); });
    document.getElementById('carousel-next').addEventListener('click', function () { show(index + 1); });
    dotsBox.addEventListener('click', function (event) {
      var dot = event.target.closest ? event.target.closest('[data-index]') : null;
      if (dot) show(Number(dot.getAttribute('data-index')));
    });
    show(0);
    window.setInterval(function () { show(index + 1); }, 6000);
  }

  function initPhotoPicker() {
    var selectedPalette = [];
    var photoReady = false;
    var photoName = '';
    var matchButton = document.getElementById('match-btn');
    var presetContainer = document.getElementById('preset-palettes');
    var swatchesContainer = document.getElementById('palette-swatches');
    var preview = document.getElementById('preview');
    var previewImage = document.getElementById('preview-image');
    var errorBox = document.getElementById('upload-error');
    var input = document.getElementById('photo-input');
    var dropZone = document.getElementById('drop-zone');

    function showError(message) {
      errorBox.textContent = message || '';
      errorBox.classList.toggle('hidden', !message);
    }

    function paintSwatches(container, colors, interactive) {
      container.innerHTML = '';
      colors.forEach(function (color) {
        var el = interactive ? document.createElement('button') : document.createElement('span');
        el.className = 'swatch swatch-lg';
        el.style.background = color;
        el.title = color;
        if (interactive) {
          el.type = 'button';
          el.setAttribute('data-palette', colors.join(','));
          if (colors.join(',') === selectedPalette.join(',')) el.style.outline = '3px solid #b4684a';
        }
        container.appendChild(el);
      });
    }

    function setPalette(colors, source) {
      selectedPalette = colors.slice(0, 6);
      paintSwatches(presetContainer, window.__presetColors || presets[0].colors, true);
      paintSwatches(swatchesContainer, selectedPalette, false);
      document.getElementById('palette-hint').textContent = source || ('Выбрано цветов: ' + selectedPalette.length);
    }

    presets.forEach(function (preset) {
      var wrapper = document.createElement('div');
      wrapper.className = 'inline';
      wrapper.style.marginBottom = '8px';
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-outline btn-sm';
      button.textContent = preset.name;
      button.addEventListener('click', function () {
        window.__presetColors = preset.colors;
        setPalette(preset.colors, 'Палитра «' + preset.name + '»');
        Array.prototype.forEach.call(presetContainer.querySelectorAll('button[data-palette]'), function (swatch) {
          swatch.style.outline = swatch.getAttribute('data-palette') === preset.colors.join(',') ? '3px solid #b4684a' : '';
        });
      });
      wrapper.appendChild(button);
      presetContainer.appendChild(wrapper);
      var row = document.createElement('div');
      row.className = 'swatches';
      preset.colors.forEach(function (color) {
        var dot = document.createElement('span');
        dot.className = 'swatch';
        dot.style.background = color;
        row.appendChild(dot);
      });
      wrapper.appendChild(row);
    });

    presetContainer.addEventListener('click', function (event) {
      var swatch = event.target.closest ? event.target.closest('[data-palette]') : null;
      if (!swatch) return;
      var colors = swatch.getAttribute('data-palette').split(',');
      setPalette(colors, 'Выбрана палитра из предложенных');
      Array.prototype.forEach.call(presetContainer.querySelectorAll('button[data-palette]'), function (item) {
        item.style.outline = item === swatch ? '3px solid #b4684a' : '';
      });
    });

    function handleFile(file) {
      showError('');
      if (!file) return;
      photoReady = false;
      photoName = file.name || '';
      matchButton.disabled = true;
      preview.classList.remove('hidden');
      previewImage.src = URL.createObjectURL(file);
      document.getElementById('palette-hint').textContent = 'Извлекаем цвета…';
      window.extractPalette(file, 5, function (err, colors) {
        if (err) {
          showError(err.message);
          document.getElementById('palette-hint').textContent = 'Не удалось извлечь палитру. Загрузите другое фото';
          return;
        }
        window.__presetColors = colors;
        setPalette(colors, 'Цвета извлечены из фотографии');
        paintSwatches(presetContainer, colors, true);
        photoReady = true;
        matchButton.disabled = false;
      });
    }

    dropZone.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () { handleFile(input.files[0]); });
    ['dragenter', 'dragover'].forEach(function (type) {
      dropZone.addEventListener(type, function (event) {
        event.preventDefault();
        dropZone.classList.add('drag');
      });
    });
    ['dragleave', 'drop'].forEach(function (type) {
      dropZone.addEventListener(type, function (event) {
        event.preventDefault();
        dropZone.classList.remove('drag');
      });
    });
    dropZone.addEventListener('drop', function (event) {
      handleFile(event.dataTransfer && event.dataTransfer.files[0]);
    });

    matchButton.addEventListener('click', function () {
      if (!photoReady || !selectedPalette.length) {
        showError('Сначала загрузите фото комнаты');
        return;
      }
      var params = [
        'recommended=1',
        'photo=1',
        'decor=1',
        'style=' + encodeURIComponent(document.getElementById('style-select').value),
        'room=' + encodeURIComponent(document.getElementById('room-select').value),
        'photoName=' + encodeURIComponent(photoName),
        'palette=' + encodeURIComponent(selectedPalette.join(','))
      ].join('&');
      window.location.href = '/catalog.html?' + params;
    });

    document.getElementById('choose-photo').addEventListener('click', function () {
      var picker = document.getElementById('upload');
      picker.classList.remove('hidden');
      picker.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    window.renderCatalogStatus(document.getElementById('catalog-status'));
  }

  initCarousel();

  window.loadCurrentUser().then(function (user) {
    var hero = document.getElementById('hero-content');
    var guest = document.getElementById('guest-only');
    var member = document.getElementById('member-only');
    if (!user) {
      hero.innerHTML = guestHero();
      guest.classList.remove('hidden');
      member.classList.add('hidden');
      return;
    }
    hero.innerHTML = memberHero(user);
    guest.classList.add('hidden');
    member.classList.remove('hidden');
    initPhotoPicker();
  });
})();
