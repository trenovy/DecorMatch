/* DecorMatch scene pipeline: анализ фото → локальный outpaint → валидация 360°-панорамы.
 * Работает офлайн: фотография остаётся структурным референсом в центральном поле зрения,
 * недостающие направления достраиваются по палитре и арт-дирекшну. */
(function () {
  'use strict';

  var PI = Math.PI;
  var TAU = PI * 2;

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function smoothstep(value) {
    var t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }
  function fract(value) { return value - Math.floor(value); }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(function (v) {
      return clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    }).join('');
  }

  function hexToRgb(hex) {
    var value = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!value) return [180, 168, 154];
    var n = parseInt(value[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function mix(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ];
  }

  function brighten(color, amount) {
    return color.map(function (c) { return clamp(c + amount, 0, 255); });
  }

  function readFileAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = function () { reject(new Error('Не удалось прочитать фото')); };
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error('Изображение не загрузилось')); };
      image.src = src;
    });
  }

  function analysePhoto(file) {
    if (!file || !/^image\//.test(file.type || '')) {
      return Promise.reject(new Error('Выберите файл изображения'));
    }
    return readFileAsDataURL(file).then(function (dataUrl) {
      return loadImage(dataUrl).then(function (image) {
        var sample = document.createElement('canvas');
        sample.width = 96;
        sample.height = 96;
        var ctx = sample.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, 96, 96);
        var data = ctx.getImageData(0, 0, 96, 96).data;

        function regionAverage(from, to) {
          var sum = [0, 0, 0];
          var count = 0;
          for (var y = Math.floor(from * 96); y < Math.floor(to * 96); y++) {
            for (var x = 0; x < 96; x++) {
              var i = (y * 96 + x) * 4;
              sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2];
              count++;
            }
          }
          return count ? [sum[0] / count, sum[1] / count, sum[2] / count] : [180, 168, 154];
        }

        var counts = Object.create(null);
        var luminance = 0;
        for (var p = 0; p < data.length; p += 4) {
          var r = data[p], g = data[p + 1], b = data[p + 2];
          luminance += (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;
          var key = (r >> 4) + ',' + (g >> 4) + ',' + (b >> 4);
          if (!counts[key]) counts[key] = { count: 0, rgb: [0, 0, 0] };
          counts[key].count++;
          counts[key].rgb[0] += r; counts[key].rgb[1] += g; counts[key].rgb[2] += b;
        }
        var palette = Object.keys(counts).sort(function (a, b) {
          return counts[b].count - counts[a].count;
        }).slice(0, 5).map(function (key) {
          var item = counts[key];
          return rgbToHex(item.rgb[0] / item.count, item.rgb[1] / item.count, item.rgb[2] / item.count);
        });

        var edges = 0;
        for (var y2 = 1; y2 < 96; y2++) {
          for (var x2 = 1; x2 < 96; x2++) {
            var idx = (y2 * 96 + x2) * 4;
            var left = ((y2 * 96 + x2 - 1) * 4);
            var diff = Math.abs(data[idx] - data[left]) + Math.abs(data[idx + 1] - data[left + 1]) +
              Math.abs(data[idx + 2] - data[left + 2]);
            if (diff > 60) edges++;
          }
        }
        var edgeDensity = edges / (95 * 95);
        var brightness = luminance / (96 * 96);
        var top = regionAverage(0, 0.28);
        var middle = regionAverage(0.28, 0.72);
        var bottom = regionAverage(0.72, 1);

        var notes = [];
        notes.push(brightness > 0.55 ? 'светлый кадр с выраженным естественным светом' : 'кадр с низким ключевым светом');
        notes.push(edgeDensity > 0.08 ? 'много мелких деталей и текстурированных поверхностей' : 'крупные спокойные поверхности');
        notes.push(bottom[0] + bottom[1] + bottom[2] > middle[0] + middle[1] + middle[2]
          ? 'нижняя зона теплее средней — вероятна деревянная отделка пола'
          : 'нижняя зона прохладнее — вероятен каменный или тёмный пол');

        return {
          dataUrl: dataUrl,
          photoName: file.name || 'photo.jpg',
          width: image.naturalWidth,
          height: image.naturalHeight,
          aspect: image.naturalWidth / image.naturalHeight,
          palette: palette,
          brightness: brightness,
          edgeDensity: edgeDensity,
          structureNotes: notes,
          regions: {
            top: rgbToHex(top[0], top[1], top[2]),
            middle: rgbToHex(middle[0], middle[1], middle[2]),
            bottom: rgbToHex(bottom[0], bottom[1], bottom[2])
          }
        };
      });
    });
  }

  function styleGrade(color, styleKey) {
    if (styleKey === 'neon') {
      return [color[0] * 0.72 + 12, color[1] * 0.82 + 14, color[2] * 1.02 + 18];
    }
    if (styleKey === 'hermitage') {
      return [color[0] * 1.02 + 12, color[1] * 0.9 + 3, color[2] * 0.78];
    }
    if (styleKey === 'dopamine') {
      return [clamp(color[0] * 1.06 + 16, 0, 255), color[1] * 1.03 + 6, color[2] * 1.04 + 6];
    }
    if (styleKey === 'scandinavian') {
      return mix(color, [245, 238, 226], 0.18);
    }
    return mix(color, [236, 222, 206], 0.1);
  }

  function generatePanorama(photoDataUrl, meta, artDirection) {
    var styleKey = (artDirection && artDirection.styleKey) || 'cinematic';
    var W = 1600;
    var H = 800;

    return loadImage(photoDataUrl).then(function (photo) {
      var sw = Math.min(1200, photo.naturalWidth || 800);
      var sh = Math.round(sw / (meta.aspect || 1.5));
      var srcCanvas = document.createElement('canvas');
      srcCanvas.width = sw;
      srcCanvas.height = sh;
      var srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
      srcCtx.drawImage(photo, 0, 0, sw, sh);
      var src = srcCtx.getImageData(0, 0, sw, sh).data;

      var ceiling = brighten(hexToRgb(meta.regions && meta.regions.top), 26);
      var wall = hexToRgb(meta.regions && meta.regions.middle);
      var floor = hexToRgb(meta.regions && meta.regions.bottom);
      if (styleKey === 'neon') {
        ceiling = [18, 22, 42]; wall = [30, 34, 64]; floor = [38, 26, 56];
      } else if (styleKey === 'hermitage') {
        wall = [124, 58, 62]; ceiling = [214, 186, 132]; floor = [150, 108, 66];
      } else if (styleKey === 'dopamine') {
        wall = [248, 228, 207]; ceiling = [255, 245, 226]; floor = [202, 144, 96];
      } else if (styleKey === 'scandinavian') {
        wall = [236, 230, 219]; ceiling = [250, 246, 238]; floor = [200, 160, 108];
      }

      var canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      var image = ctx.createImageData(W, H);
      var out = image.data;

      var fovV = 55 * PI / 180;
      var tanV = Math.tan(fovV / 2);
      var tanH = tanV * (meta.aspect || 1.5);
      var cosHalf = Math.cos(Math.atan(tanH));
      var preserved = 0;

      for (var y = 0; y < H; y++) {
        var t = (y + 0.5) / H;
        var lat = PI / 2 - t * PI;
        var poleFade = Math.min(1, t * 10, (1 - t) * 10);
        for (var x = 0; x < W; x++) {
          var lon = ((x + 0.5) / W) * TAU - PI;
          var base;
          if (t < 0.3) base = mix(ceiling, wall, smoothstep(t / 0.3) * 0.28);
          else if (t < 0.72) base = mix(wall, brighten(wall, -18), smoothstep((t - 0.3) / 0.42) * 0.35);
          else base = mix(floor, brighten(floor, -28), smoothstep((t - 0.72) / 0.28) * 0.45);

          if (styleKey === 'neon' && t > 0.28 && t < 0.86) {
            var glow = (Math.sin(lon * 3 + t * 11) + 1) / 2;
            base = mix(base, glow > 0.5 ? [255, 79, 163] : [79, 227, 255], glow * 0.2 * poleFade);
          } else if (styleKey === 'hermitage' && (Math.abs(t - 0.3) < 0.008 || Math.abs(t - 0.72) < 0.008)) {
            base = mix(base, [226, 190, 106], 0.75);
          } else if (styleKey === 'dopamine' && t > 0.3 && t < 0.72) {
            var block = Math.floor(((lon + PI) / TAU) * 6) % 3;
            var accent = [[255, 212, 92], [105, 198, 179], [255, 159, 104]][block];
            base = mix(base, accent, 0.16 * poleFade);
          } else if (styleKey === 'scandinavian' && t > 0.34 && t < 0.7) {
            base = mix(base, [143, 169, 129], (Math.sin(lon * 2) + 1) * 0.05 * poleFade);
          }

          var noise = (fract(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) - 0.5) * 14 * poleFade;
          var idx = (y * W + x) * 4;

          /* Central photo region: точная геометрия, мебель и точка съёмки остаются из фото */
          var cl = Math.cos(lat);
          var dx = cl * Math.sin(lon);
          var dy = Math.sin(lat);
          var dz = cl * Math.cos(lon);
          var alpha = 0;
          var sx = 0;
          var sy = 0;
          if (dz > cosHalf) {
            var ndcX = (dx / dz) / tanH;
            var ndcY = (dy / dz) / tanV;
            if (Math.abs(ndcX) <= 1 && Math.abs(ndcY) <= 1) {
              sx = clamp(Math.floor((ndcX + 1) / 2 * sw), 0, sw - 1);
              sy = clamp(Math.floor((1 - ndcY) / 2 * sh), 0, sh - 1);
              alpha = smoothstep((dz - cosHalf) / 0.1);
            }
          }

          if (alpha > 0) {
            var si = (sy * sw + sx) * 4;
            var graded = styleGrade([src[si], src[si + 1], src[si + 2]], styleKey);
            base = mix(base, graded, alpha);
            if (alpha > 0.5) preserved++;
          }

          out[idx] = clamp(base[0] + noise, 0, 255);
          out[idx + 1] = clamp(base[1] + noise, 0, 255);
          out[idx + 2] = clamp(base[2] + noise, 0, 255);
          out[idx + 3] = 255;
        }
      }

      ctx.putImageData(image, 0, 0);
      drawNarrativeDetails(ctx, W, H, styleKey, wall, floor);

      var validation = validateCanvas(canvas);
      validation.structureOk = preserved / (W * H) > 0.025;
      validation.preservedRatio = preserved / (W * H);
      validation.ok = validation.aspectOk && validation.seamsOk && validation.structureOk;

      return {
        dataUrl: canvas.toDataURL('image/png'),
        width: W,
        height: H,
        validation: validation,
        artDirection: artDirection
      };
    });
  }

  /* HappyOyster принимает first frame только Landscape 1.5–2.0 и до 6 МБ.
   * Фото вписывается без обрезки: геометрия и точка съёмки не меняются. */
  function prepareHappyFrame(photoDataUrl, meta) {
    return loadImage(photoDataUrl).then(function (photo) {
      var W = 1280;
      var H = 720;
      var canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      var ctx = canvas.getContext('2d');
      var background = (meta && meta.regions && meta.regions.middle) ||
        (meta && meta.palette && meta.palette[0]) || '#ded5c7';
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, W, H);

      var scale = Math.min(W / photo.naturalWidth, H / photo.naturalHeight);
      var width = photo.naturalWidth * scale;
      var height = photo.naturalHeight * scale;
      var x = (W - width) / 2;
      var y = (H - height) / 2;
      ctx.drawImage(photo, x, y, width, height);
      return canvas.toDataURL('image/jpeg', 0.86);
    });
  }

  function xFromLon(lon, W) { return (lon + PI) / TAU * W; }

  function drawNarrativeDetails(ctx, W, H, styleKey, wall, floor) {
    ctx.save();
    ctx.lineJoin = 'round';

    /* Симметричные детали по бокам от исходного кадра */
    [xFromLon(-0.82 * PI, W), xFromLon(0.82 * PI, W)].forEach(function (cx, index) {
      var y = H * 0.39;
      ctx.fillStyle = styleKey === 'neon' ? 'rgba(79,227,255,.16)' : 'rgba(86,60,38,.75)';
      ctx.fillRect(cx - 58, y - 40, 116, 80);
      ctx.strokeStyle = styleKey === 'hermitage' ? '#d8b065' : 'rgba(245,235,215,.75)';
      ctx.lineWidth = 5;
      ctx.strokeRect(cx - 58, y - 40, 116, 80);
      ctx.fillStyle = index ? 'rgba(143,169,129,.65)' : 'rgba(214,150,104,.65)';
      ctx.fillRect(cx - 46, y - 28, 92, 56);
    });

    /* Растение у стены */
    var px = xFromLon(0.68 * PI, W);
    var py = H * 0.7;
    ctx.fillStyle = 'rgba(150,110,75,.85)';
    ctx.beginPath();
    ctx.moveTo(px - 24, py); ctx.lineTo(px + 24, py); ctx.lineTo(px + 17, py + 52); ctx.lineTo(px - 17, py + 52);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#5f9257';
    ctx.lineWidth = 7;
    [[-42, -68], [40, -74], [-30, -96], [32, -102], [0, -120]].forEach(function (leaf) {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px + leaf[0] * 0.4, py + leaf[1] * 0.5, px + leaf[0], py + leaf[1]);
      ctx.stroke();
    });

    /* Торшер */
    var lx = xFromLon(-0.7 * PI, W);
    var ly = H * 0.7;
    ctx.strokeStyle = 'rgba(70,60,50,.8)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(lx, ly + 40); ctx.lineTo(lx, ly - 80); ctx.stroke();
    ctx.fillStyle = styleKey === 'neon' ? 'rgba(255,79,163,.6)' : 'rgba(255,235,190,.85)';
    ctx.beginPath();
    ctx.moveTo(lx - 32, ly - 80); ctx.lineTo(lx + 32, ly - 80);
    ctx.lineTo(lx + 22, ly - 125); ctx.lineTo(lx - 22, ly - 125);
    ctx.closePath(); ctx.fill();

    ctx.restore();
  }

  function validateCanvas(canvas) {
    var v = document.createElement('canvas');
    v.width = 320;
    v.height = 160;
    var ctx = v.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0, v.width, v.height);
    var data = ctx.getImageData(0, 0, v.width, v.height).data;

    function diff(a, b) {
      return (Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) +
        Math.abs(data[a + 2] - data[b + 2])) / (3 * 255);
    }

    var leftRight = 0;
    var top = 0;
    var bottom = 0;
    var y, x;
    for (y = 0; y < v.height; y++) {
      leftRight += diff((y * v.width) * 4, (y * v.width + v.width - 1) * 4);
    }
    for (x = 1; x < v.width; x++) {
      top += diff(x * 4, (x - 1) * 4);
      bottom += diff(((v.height - 1) * v.width + x) * 4, ((v.height - 1) * v.width + x - 1) * 4);
    }
    leftRight /= v.height;
    top /= (v.width - 1);
    bottom /= (v.width - 1);
    var seamScore = Math.max(leftRight, top, bottom);
    var aspect = canvas.width / canvas.height;
    return {
      width: canvas.width,
      height: canvas.height,
      aspect: aspect,
      aspectOk: Math.abs(aspect - 2) < 0.01,
      leftRightDiff: leftRight,
      poleTopVariation: top,
      poleBottomVariation: bottom,
      seamScore: seamScore,
      seamsOk: seamScore < 0.05,
      ok: false
    };
  }

  window.ScenePipeline = {
    analysePhoto: analysePhoto,
    generatePanorama: generatePanorama,
    prepareHappyFrame: prepareHappyFrame,
    loadImage: loadImage
  };
})();
