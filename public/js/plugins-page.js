(function () {
  'use strict';

  window.renderChrome('plugins');
  var list = document.getElementById('plugins-list');
  var errorBox = document.getElementById('plugin-error');

  function render(plugins) {
    if (!plugins.length) {
      list.innerHTML = '<div class="empty">Плагины не установлены. Базовый каталог работает обычным образом.</div>';
      return;
    }
    list.innerHTML = plugins.map(function (plugin) {
      var manifest = plugin.manifest || {};
      var count = (manifest.products || []).length;
      return '<div class="card panel" style="box-shadow:none">' +
        '<div class="inline" style="justify-content:space-between"><strong>' + window.escapeHtml(manifest.name || plugin.name) + '</strong>' +
        '<span class="badge ' + (plugin.enabled ? 'badge-green' : '') + '">' + (plugin.enabled ? 'Активен' : 'Отключён') + '</span></div>' +
        '<div class="small muted">Версия ' + window.escapeHtml(manifest.version || '—') + ' · товаров: ' + count +
        ' · установлен ' + new Date(plugin.installedAt).toLocaleString('ru-RU') + '</div>' +
        '<p class="small">' + window.escapeHtml(manifest.description || '') + '</p>' +
        '<div class="inline"><button class="btn btn-outline btn-sm" data-toggle="' + window.escapeHtml(plugin.id) + '">' +
        (plugin.enabled ? 'Отключить' : 'Включить') + '</button>' +
        '<button class="btn btn-ghost btn-sm" data-remove="' + window.escapeHtml(plugin.id) + '">Удалить</button></div></div>';
    }).join('');
  }

  function load() {
    return window.apiGet('/api/plugins').then(function (data) { render(data.plugins); });
  }

  window.apiGet('/api/plugin-docs').then(function (data) {
    document.getElementById('manifest-example').textContent = JSON.stringify(data.manifestExample, null, 2);
  }).catch(function () { /* Документация не обязательна для работы */ });

  document.getElementById('plugin-file').addEventListener('change', function (event) {
    var file = event.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (e) {
      document.getElementById('plugin-json').value = e.target.result;
    };
    reader.readAsText(file);
  });

  document.getElementById('install-btn').addEventListener('click', function () {
    errorBox.classList.add('hidden');
    var raw = document.getElementById('plugin-json').value.trim();
    if (!raw) {
      errorBox.textContent = 'Выберите файл или вставьте JSON манифеста';
      errorBox.classList.remove('hidden');
      return;
    }
    var manifest;
    try { manifest = JSON.parse(raw); }
    catch (e) {
      errorBox.textContent = 'Некорректный JSON: ' + e.message;
      errorBox.classList.remove('hidden');
      return;
    }
    window.apiPost('/api/plugins/install', { manifest: manifest }).then(function () {
      window.toast('Плагин установлен');
      document.getElementById('plugin-json').value = '';
      return load();
    }).catch(function (err) {
      errorBox.textContent = err.message;
      errorBox.classList.remove('hidden');
    });
  });

  list.addEventListener('click', function (event) {
    var toggle = event.target.closest ? event.target.closest('[data-toggle]') : null;
    var remove = event.target.closest ? event.target.closest('[data-remove]') : null;
    if (toggle) {
      window.apiPut('/api/plugins/' + encodeURIComponent(toggle.getAttribute('data-toggle'))).then(function () {
        window.toast('Состояние плагина изменено');
        load();
      }).catch(function (err) { window.toast(err.message); });
    }
    if (remove) {
      if (!window.confirm('Удалить плагин?')) return;
      window.apiDelete('/api/plugins/' + encodeURIComponent(remove.getAttribute('data-remove'))).then(function () {
        window.toast('Плагин удалён');
        load();
      }).catch(function (err) { window.toast(err.message); });
    }
  });

  window.loadCurrentUser().then(function (user) {
    if (!user) {
      list.innerHTML = '<div class="empty">Для установки плагинов <a href="/login.html?next=/plugins.html">войдите в систему</a>.</div>';
    }
    return load();
  });
})();
