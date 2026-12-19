(function () {
  'use strict';

  window.__activeNav = 'ai-room';
  window.loadCurrentUser().then(function (user) {
    if (!user) {
      window.location.replace('/login.html?next=' + encodeURIComponent('/ai-room.html'));
    }
  });

  var sceneError = document.getElementById('scene-error');
  var sceneStatus = document.getElementById('scene-status');
  var sourceImage = document.getElementById('ai-source');
  var promptInput = document.getElementById('ai-prompt');
  var analysisBox = document.getElementById('ai-analysis');
  var sceneBrief = document.getElementById('scene-brief');
  var scenePrompts = document.getElementById('scene-prompts');
  var sceneValidation = document.getElementById('scene-validation');
  var productsBox = document.getElementById('ai-products');
  var pending = document.getElementById('ai-pending');
  var resultBox = document.getElementById('ai-result');
  var immersive = document.getElementById('ai-immersive');
  var stage = document.getElementById('immersive-stage');
  var layer = document.getElementById('immersive-layer');
  var video = document.getElementById('happy-video');
  var immersiveBadge = document.getElementById('immersive-badge');
  var immersiveHint = document.getElementById('immersive-hint');
  var generateButton = document.getElementById('ai-generate');

  var selectedIds = {};
  var lastProducts = {};
  var lastResult = null;
  var photoName = '';
  var photoMeta = null;
  var photoDataUrl = '';
  var currentJob = null;
  var pollTimer = 0;
  var panoViewer = null;
  var happyTravel = null;
  var happyUnsubscribers = [];
  var generating = false;

  function escape(value) { return window.escapeHtml(value); }

  function showError(element, message) {
    element.textContent = message;
    element.classList.remove('hidden');
  }

  function hideError(element) { element.classList.add('hidden'); }

  function setStage(name, state, message) {
    var chips = document.querySelectorAll('#scene-stages .scene-stage');
    Array.prototype.forEach.call(chips, function (chip) {
      chip.classList.remove('active', 'done', 'error');
      var order = ['upload', 'analysis', 'generation', 'seams', 'ready'];
      if (order.indexOf(chip.getAttribute('data-stage')) <= order.indexOf(name) && state !== 'error' && state !== 'active') {
        chip.classList.add('done');
      }
    });
    var current = document.querySelector('#scene-stages [data-stage="' + name + '"]');
    if (current) {
      current.classList.remove('done');
      current.classList.add(state === 'error' ? 'error' : state === 'active' ? 'active' : 'done');
    }
    if (message) sceneStatus.textContent = message;
  }

  function resetStages() {
    Array.prototype.forEach.call(document.querySelectorAll('#scene-stages .scene-stage'), function (chip) {
      chip.classList.remove('active', 'done', 'error');
    });
  }

  function publicPhotoMeta() {
    if (!photoMeta) return {};
    var copy = {};
    Object.keys(photoMeta).forEach(function (key) {
      if (key !== 'dataUrl' && key !== 'blob') copy[key] = photoMeta[key];
    });
    return copy;
  }

  function makeThumbnail(dataUrl) {
    if (!dataUrl) return Promise.resolve('');
    return window.ScenePipeline.loadImage(dataUrl).then(function (image) {
      var canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 320;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.68);
    }).catch(function () { return ''; });
  }

  function clearPoll() {
    if (pollTimer) {
      window.clearTimeout(pollTimer);
      pollTimer = 0;
    }
  }

  function schedulePoll(jobId, delay) {
    clearPoll();
    pollTimer = window.setTimeout(function () { pollJob(jobId); }, delay || 1600);
  }

  /* ---------- Загрузка фото ---------- */

  var drop = document.getElementById('ai-drop');
  var fileInput = document.getElementById('ai-file');
  drop.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () { loadPhoto(fileInput.files[0]); });
  ['dragenter', 'dragover'].forEach(function (type) {
    drop.addEventListener(type, function (event) { event.preventDefault(); drop.classList.add('drag'); });
  });
  ['dragleave', 'drop'].forEach(function (type) {
    drop.addEventListener(type, function (event) { event.preventDefault(); drop.classList.remove('drag'); });
  });
  drop.addEventListener('drop', function (event) {
    loadPhoto(event.dataTransfer && event.dataTransfer.files[0]);
  });

  function loadPhoto(file) {
    if (!file) return;
    hideError(sceneError);
    setStage('upload', 'active', 'Анализируем загруженное фото…');
    window.ScenePipeline.analysePhoto(file).then(function (meta) {
      photoMeta = meta;
      photoDataUrl = meta.dataUrl;
      photoName = meta.photoName;
      sourceImage.src = meta.dataUrl;
      sourceImage.classList.remove('hidden');
      setStage('upload', 'done', 'Фото ' + meta.width + '×' + meta.height + ' загружено, структура зафиксирована');
    }).catch(function (error) {
      setStage('upload', 'error', 'Не удалось прочитать фото');
      showError(sceneError, error.message || 'Выберите фото комнаты');
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll('#ai-examples .chip-btn'), function (button) {
    button.addEventListener('click', function () { promptInput.value = button.textContent; });
  });

  /* ---------- Арт-дирекшн и отчёт ---------- */

  function renderArtDirection(art) {
    var bullets = (art.brief || []).map(function (line) {
      return '<li>' + escape(line) + '</li>';
    }).join('');
    analysisBox.innerHTML = '<div class="card panel"><span class="badge badge-blue">Арт-дирекшн</span>' +
      '<h3 class="mt-16">' + escape(art.styleName) + '</h3>' +
      '<ol class="brief-list">' + bullets + '</ol>' +
      '<div class="swatches mt-16">' + (art.palette || []).map(function (color) {
        return '<span class="swatch swatch-lg" style="background:' + escape(color) + '" title="' + escape(color) + '"></span>';
      }).join('') + '</div></div>';
    sceneBrief.innerHTML = '<strong class="small">5 правил арт-директора</strong><ol class="brief-list">' + bullets + '</ol>';
    scenePrompts.innerHTML =
      '<div class="prompt-block"><strong class="small">Positive prompt</strong><p>' + escape(art.positivePrompt) + '</p></div>' +
      '<div class="prompt-block"><strong class="small">Negative prompt</strong><p>' + escape(art.negativePrompt) + '</p></div>' +
      '<div class="prompt-block"><strong class="small">Не меняем без вашей просьбы</strong><ul>' +
      (art.unchangedElements || []).map(function (item) { return '<li>' + escape(item) + '</li>'; }).join('') + '</ul></div>';
  }

  function renderValidation(validation, provider) {
    var providerLabel = provider === 'happyoyster' ? 'HappyOyster · 3D/360' : 'Локальный outpaint · equirectangular';
    sceneValidation.innerHTML = '<strong class="small">Проверка результата</strong>' +
      '<div class="validation-grid mt-8">' +
      '<span class="badge ' + (provider === 'happyoyster' ? 'badge-blue' : (validation.aspectOk ? 'badge-green' : 'badge-accent')) + '">' +
      providerLabel + '</span>' +
      (validation.aspectOk != null
        ? '<span class="badge ' + (validation.aspectOk ? 'badge-green' : 'badge-accent') + '">2:1 · ' +
          (validation.width || 0) + '×' + (validation.height || 0) + '</span>' +
          '<span class="badge ' + (validation.seamsOk ? 'badge-green' : 'badge-accent') + '">Швы · ' +
          Math.round((validation.seamScore || 0) * 100) + '%</span>' +
          '<span class="badge ' + (validation.structureOk ? 'badge-green' : 'badge-accent') + '">Структура фото сохранена</span>'
        : '<span class="badge badge-green">Структурный референс использован</span>') +
      '</div>';
  }

  /* ---------- Генерация ---------- */

  generateButton.addEventListener('click', function () {
    if (generating) return;
    hideError(sceneError);
    var description = promptInput.value.trim();
    if (!description) {
      showError(sceneError, 'Напишите пожелания для генерации');
      return;
    }
    if (!photoMeta || !photoDataUrl) {
      showError(sceneError, 'Сначала загрузите фото комнаты');
      return;
    }

    generating = true;
    currentJob = null;
    selectedIds = {};
    lastProducts = {};
    lastResult = null;
    clearPoll();
    closeImmersive();
    resultBox.classList.add('hidden');
    pending.classList.remove('hidden');
    pending.innerHTML = '<div class="ai-pending-ring"></div><strong>Анализируем фото и пожелания…</strong>' +
      '<span class="small muted">Формируем арт-дирекшн и список неизменных элементов</span>';
    generateButton.disabled = true;
    generateButton.textContent = 'Готовим сцену…';
    resetStages();
    setStage('upload', 'done', 'Фото загружено');
    setStage('analysis', 'active', 'Анализируем структуру и стиль');

    window.ScenePipeline.prepareHappyFrame(photoDataUrl, photoMeta).then(function (happyFrame) {
      return window.apiPost('/api/scene/brief', {
        description: description,
        photoMeta: publicPhotoMeta()
      }).then(function (briefData) {
        renderArtDirection(briefData.artDirection);
        setStage('analysis', 'done', 'Арт-дирекшн готов');
        setStage('generation', 'active', 'Создаём 360-сцену…');
        pending.innerHTML = '<div class="ai-pending-ring"></div><strong>Генерируем интерьер…</strong>' +
          '<span class="small muted">Строим сцену по фото, не меняя геометрию комнаты</span>';
        return window.apiPost('/api/scene/jobs', {
          description: description,
          photoMeta: publicPhotoMeta(),
          photoDataUrl: happyFrame
        });
      }).then(function (jobData) {
        currentJob = jobData.jobId;
        pollJob(currentJob);
      });
    }).catch(function (error) {
      generating = false;
      generateButton.disabled = false;
      generateButton.textContent = 'Сгенерировать 3D-идею';
      pending.classList.add('hidden');
      setStage('analysis', 'error', 'Ошибка подготовки сцены');
      showError(sceneError, error.message || 'Не удалось запустить генерацию');
    });
  });

  function pollJob(jobId) {
    window.apiGet('/api/scene/jobs/' + encodeURIComponent(jobId)).then(function (data) {
      var job = data.job;
      currentJob = job;
      if (job.artDirection) renderArtDirection(job.artDirection);
      (job.logs || []).slice(-6).forEach(function (entry) {
        if (entry.stage === 'queued' || entry.stage === 'viewer') return;
        sceneStatus.textContent = entry.message;
      });

      if (job.provider === 'happyoyster') {
        if (job.providerStatus === 'generating') {
          setStage('generation', 'active', 'HappyOyster строит 3D-мир по вашему фото…');
          return schedulePoll(jobId, 2200);
        }
        if (job.providerStatus === 'ready') {
          setStage('seams', 'done', 'HappyOyster сформировал цельную 360-сцену');
          return finishJob(job, { kind: 'happyoyster', image: job.firstFrame || '' });
        }
        if (job.providerStatus === 'failed') {
          setStage('generation', 'active', 'HappyOyster не справился — переключаемся на локальную панораму');
          return generateLocalPanorama(job);
        }
      }
      if (job.status === 'ready') {
        return finishJob(job, { kind: 'local', image: job.result && job.result.dataUrl });
      }
      if (job.status === 'error') {
        throw new Error(job.logs && job.logs.length ? job.logs[job.logs.length - 1].message : 'Генерация завершилась ошибкой');
      }
      return generateLocalPanorama(job);
    }).catch(function (error) {
      clearPoll();
      generating = false;
      generateButton.disabled = false;
      generateButton.textContent = 'Сгенерировать 3D-идею';
      pending.classList.add('hidden');
      setStage('generation', 'error', 'Генерация не выполнена');
      showError(sceneError, error.message || 'Ошибка генерации');
    });
  }

  function generateLocalPanorama(job) {
    setStage('generation', 'active', 'Достраиваем невидимые направления по палитре фото…');
    return window.ScenePipeline.generatePanorama(photoDataUrl, photoMeta, job.artDirection).then(function (pano) {
      setStage('seams', 'active', 'Проверяем швы и структуру 360°-панорамы');
      var validation = pano.validation || {};
      if (!validation.ok) {
        var reason = !validation.aspectOk ? 'панорама не имеет соотношение 2:1'
          : !validation.seamsOk ? 'обнаружены видимые швы'
            : 'структура исходного фото не сохранена';
        throw new Error('Панорама не прошла проверку: ' + reason);
      }
      return window.apiPost('/api/scene/jobs/' + encodeURIComponent(job.id) + '/complete', {
        status: 'ok',
        validation: validation,
        result: {
          kind: 'local',
          width: pano.width,
          height: pano.height,
          source: 'client-canvas'
        }
      }).then(function (complete) {
        return finishJob(complete.job || job, {
          kind: 'local', image: pano.dataUrl, validation: validation
        });
      });
    }).catch(function (error) {
      window.apiPost('/api/scene/jobs/' + encodeURIComponent(job.id) + '/complete', {
        status: 'error',
        validation: {},
        error: error.message
      }).catch(function () {});
      throw error;
    });
  }

  function finishJob(job, result) {
    clearPoll();
    generating = false;
    generateButton.disabled = false;
    generateButton.textContent = 'Сгенерировать 3D-идею';

    var art = job.artDirection || {};
    var isHappy = result.kind === 'happyoyster';
    var validation = isHappy ? { aspectOk: null } : (result.validation || job.validation || {});
    renderValidation(validation, result.kind);
    setStage('ready', 'done', 'Результат готов — можно осмотреться и сохранить проект');

    lastResult = {
      kind: result.kind,
      name: art.styleName || 'Ваша комната',
      desc: (art.brief || [])[2] || (art.brief || [])[0] || '',
      style: art.catalogStyle || 'loft',
      colors: (art.palette && art.palette.length ? art.palette : photoMeta.palette || []).slice(0, 6),
      image: result.image || '',
      thumbnail: '',
      jobId: job.id,
      provider: job.provider,
      validation: validation,
      artDirection: art
    };
    var capturedResult = lastResult;
    if (capturedResult.image && !isHappy) {
      makeThumbnail(capturedResult.image).then(function (thumb) {
        capturedResult.thumbnail = thumb;
      });
    }
    layer.style.backgroundImage = lastResult.image ? 'url("' + lastResult.image + '")' : '';
    document.getElementById('immersive-title').textContent = lastResult.name;
    immersiveBadge.textContent = isHappy ? 'HappyOyster · 3D/360' : '360° панорама';
    immersiveHint.textContent = isHappy
      ? 'Сцена HappyOyster · управление в реальном времени'
      : 'Перетащите, чтобы осмотреться · колесо мыши — приближение';
    pending.classList.add('hidden');
    resultBox.classList.remove('hidden');

    var roomSelect = document.getElementById('save-room');
    var request = {
      style: lastResult.style,
      room: roomSelect ? roomSelect.value : 'living',
      palette: lastResult.colors,
      category: 'decor',
      decorOnly: true
    };
    if (lastResult.colors.length) request.photo = true;

    return window.apiPost('/api/recommendations', request).then(function (data) {
      renderProducts((data.products || []).slice(0, 4));
    }).catch(function () {
      renderProducts([]);
    }).then(function () {
      openImmersive();
    });
  }

  function renderProducts(items) {
    selectedIds = {};
    lastProducts = {};
    items.forEach(function (product) {
      lastProducts[product.id] = product;
      selectedIds[product.id] = true;
    });
    productsBox.innerHTML = items.length
      ? '<h4>Реальные товары каталога в сцене</h4><div class="grid grid-2">' + items.map(function (product) {
        return '<div class="line-item"><img ' + window.imageAttrs(product.image, product.name, product.color) + ' alt="">' +
          '<div class="grow"><div class="name">' + escape(product.name) + '</div>' +
          '<div class="meta">' + window.formatPrice(product.price) + '</div>' +
          (product.description ? '<div class="small muted">' + escape(product.description) + '</div>' : '') +
          '</div><button class="btn btn-primary btn-sm" data-select="' + escape(product.id) + '">✓</button></div>';
      }).join('') + '</div>'
      : '<p class="muted">Подбор товаров временно недоступен. Проект можно сохранить без списка покупок.</p>';
  }

  productsBox.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-select]') : null;
    if (!button) return;
    var id = button.getAttribute('data-select');
    if (selectedIds[id]) {
      delete selectedIds[id];
      button.classList.remove('btn-primary');
      button.classList.add('btn-outline');
      button.textContent = '＋';
    } else {
      selectedIds[id] = true;
      button.classList.remove('btn-outline');
      button.classList.add('btn-primary');
      button.textContent = '✓';
    }
  });

  /* ---------- Просмотр результата ---------- */

  function destroyPano() {
    if (panoViewer) {
      panoViewer.destroy();
      panoViewer = null;
    }
  }

  function destroyHappy() {
    happyUnsubscribers.forEach(function (unsubscribe) { unsubscribe(); });
    happyUnsubscribers = [];
    if (happyTravel) {
      var travel = happyTravel;
      happyTravel = null;
      travel.end().catch(function () {});
    }
  }

  function openImmersive() {
    if (!lastResult) return;
    immersive.classList.remove('hidden');
    document.body.classList.add('immersive-open');
    if (lastResult.kind === 'happyoyster') startHappyViewer();
    else startPanoViewer();
  }

  function closeImmersive() {
    immersive.classList.add('hidden');
    document.body.classList.remove('immersive-open');
    destroyPano();
    destroyHappy();
  }

  function startPanoViewer() {
    destroyHappy();
    destroyPano();
    video.classList.add('hidden');
    video.pause && video.pause();
    layer.classList.add('hidden');
    if (!lastResult.image) return;
    panoViewer = window.PanoViewer.mount(stage, lastResult.image);
    setControlState(true);
  }

  function setControlState(enabled) {
    ['immersive-left', 'immersive-right', 'immersive-zoom-in', 'immersive-zoom-out'].forEach(function (id) {
      var button = document.getElementById(id);
      if (button) button.disabled = !enabled;
    });
  }

  function startHappyViewer() {
    destroyPano();
    layer.classList.remove('hidden');
    setControlState(false);
    immersiveHint.textContent = 'Подключаем HappyOyster…';
    window.apiPost('/api/scene/jobs/' + encodeURIComponent(lastResult.jobId) + '/session', {}).then(function (data) {
      var session = data.session;
      var loadModule = new Function('url', 'return import(url);');
      return loadModule('https://cdn.jsdelivr.net/npm/@happy-oyster/js-sdk@0.1.5/+esm').then(function (sdk) {
        destroyHappy();
        video.classList.remove('hidden');
        video.playsInline = true;
        video.muted = true;
        var engine = new sdk.HappyOysterEngine({
          APIHost: session.apiHost,
          model: session.model,
          token: session.token,
          logLevel: 'warn'
        });
        happyTravel = engine.createTravel({ ticket: session.ticket, videoElement: video });
        happyUnsubscribers.push(happyTravel.on('statusChanged', function (status) {
          immersiveHint.textContent = 'HappyOyster: ' + status;
        }));
        happyUnsubscribers.push(happyTravel.onError(function (error) {
          immersiveHint.textContent = 'HappyOyster: ' + (error && error.message ? error.message : 'ошибка соединения');
        }));
        return happyTravel.start().then(function () {
          immersiveHint.textContent = 'HappyOyster · сцена в реальном времени';
        });
      });
    }).catch(function (error) {
      video.classList.add('hidden');
      layer.classList.remove('hidden');
      immersiveHint.textContent = '3D-сцена HappyOyster готова; SDK недоступен — показан кадр сцены';
      window.toast(error.message || 'Не удалось открыть 3D-сессию HappyOyster');
    });
  }

  document.getElementById('immersive-close').addEventListener('click', closeImmersive);
  document.getElementById('ai-immersive-open').addEventListener('click', openImmersive);
  document.getElementById('ai-save-open').addEventListener('click', openSaveModal);
  document.getElementById('immersive-save').addEventListener('click', function () {
    closeImmersive();
    openSaveModal();
  });
  document.getElementById('immersive-left').addEventListener('click', function () {
    if (panoViewer) panoViewer.rotate(60, 0);
  });
  document.getElementById('immersive-right').addEventListener('click', function () {
    if (panoViewer) panoViewer.rotate(-60, 0);
  });
  document.getElementById('immersive-zoom-in').addEventListener('click', function () {
    if (panoViewer) panoViewer.zoom(-8);
  });
  document.getElementById('immersive-zoom-out').addEventListener('click', function () {
    if (panoViewer) panoViewer.zoom(8);
  });

  document.addEventListener('keydown', function (event) {
    if (immersive.classList.contains('hidden')) return;
    if (event.key === 'Escape') closeImmersive();
    if (event.key === 'ArrowLeft' && panoViewer) panoViewer.rotate(30, 0);
    if (event.key === 'ArrowRight' && panoViewer) panoViewer.rotate(-30, 0);
    if (event.key === 'ArrowUp' && panoViewer) panoViewer.rotate(0, 20);
    if (event.key === 'ArrowDown' && panoViewer) panoViewer.rotate(0, -20);
  });

  /* ---------- Сохранение проекта ---------- */

  function openSaveModal() {
    if (!lastResult) {
      window.toast('Сначала сгенерируйте идею');
      return;
    }
    var ids = Object.keys(selectedIds);
    window.getGuestItems().forEach(function (item) { ids.push(item.productId); });
    ids = ids.filter(function (id, index) { return ids.indexOf(id) === index; });

    var container = document.getElementById('save-items');
    container.innerHTML = ids.length ? ids.map(function (id) {
      var product = lastProducts[id];
      var name = product ? product.name : id;
      var price = product ? window.formatPrice(product.price) : '';
      return '<label class="save-item"><input type="checkbox" checked value="' + escape(id) + '">' +
        '<span>' + escape(name) + '</span><span class="muted">' + price + '</span></label>';
    }).join('') : '<p class="small muted">Товары не выбраны — проект будет сохранён без списка покупок.</p>';

    document.getElementById('save-name').value = 'Ремонт: ' + lastResult.name;
    document.getElementById('save-style').value = lastResult.style;
    document.getElementById('save-error').classList.add('hidden');
    window.openModal('save-modal');
  }

  document.getElementById('save-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var errorElement = document.getElementById('save-error');
    hideError(errorElement);
    var checked = Array.prototype.map.call(document.querySelectorAll('#save-items input:checked'), function (input) {
      return input.value;
    });
    var items = checked.map(function (id) {
      var guest = window.getGuestItems().filter(function (item) { return item.productId === id; })[0];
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
      items: items,
      scene: {
        kind: lastResult.kind,
        provider: lastResult.provider,
        jobId: lastResult.jobId,
        image: lastResult.kind === 'local' ? (lastResult.thumbnail || '') : '',
        worldId: lastResult.kind === 'happyoyster' ? (currentJob && currentJob.worldId) || '' : '',
        artDirection: lastResult.artDirection,
        validation: lastResult.validation
      }
    }).then(function (data) {
      var keep = window.getGuestItems().filter(function (item) { return checked.indexOf(item.productId) === -1; });
      window.setGuestItems(keep);
      window.setActiveProjectId(data.project.id);
      window.closeModal('save-modal');
      window.toast('Проект сохранён');
      window.location.href = '/cart.html';
    }).catch(function (error) {
      showError(errorElement, error.message);
    });
  });

  window.addEventListener('beforeunload', function () {
    clearPoll();
    destroyHappy();
  });
})();
