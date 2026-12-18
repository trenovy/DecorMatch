(function () {
  'use strict';

  window.renderChrome('index');
  window.loadCurrentUser();
  window.renderCatalogStatus(document.getElementById('catalog-status'));

  var presets = [
    { name: 'Скандинавский свет', colors: ['#e9e3d5', '#c8a06c', '#ded5c7', '#a8b5a0'] },
    { name: 'Тёплая терракота', colors: ['#b76b4a', '#d8c9b2', '#e9dfcc', '#8b6747'] },
    { name: 'Лофт и графит', colors: ['#353535', '#8f9297', '#7a5c43', '#c5a059'] },
    { name: 'Свежая зелень', colors: ['#a8b5a0', '#e9e3d5', '#5b7f55', '#d9e4d6'] }
  ];

  var selectedPalette = [];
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

  presetContainer.innerHTML = '';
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
      /* выделяем выбранную палитру */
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
    preview.classList.remove('hidden');
    previewImage.src = URL.createObjectURL(file);
    document.getElementById('palette-hint').textContent = 'Извлекаем цвета…';
    window.extractPalette(file, 5, function (err, colors) {
      if (err) {
        showError(err.message);
        document.getElementById('palette-hint').textContent = 'Не удалось извлечь палитру, выберите готовую';
        return;
      }
      window.__presetColors = colors;
      setPalette(colors, 'Цвета извлечены из фотографии');
      paintSwatches(presetContainer, colors, true);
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

  document.getElementById('match-btn').addEventListener('click', function () {
    var palette = selectedPalette.length
      ? selectedPalette
      : presets[0].colors;
    var params = [
      'recommended=1',
      'style=' + encodeURIComponent(document.getElementById('style-select').value),
      'room=' + encodeURIComponent(document.getElementById('room-select').value),
      'palette=' + encodeURIComponent(palette.join(','))
    ].join('&');
    window.location.href = '/catalog.html?' + params;
  });
})();
