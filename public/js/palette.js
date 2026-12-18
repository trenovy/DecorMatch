(function () {
  'use strict';

  function rgbToHex(r, g, b) {
    function part(v) {
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return s.length === 1 ? '0' + s : s;
    }
    return '#' + part(r) + part(g) + part(b);
  }

  function distance(a, b) {
    var dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
    return dr * dr + dg * dg + db * db;
  }

  function luminance(c) { return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; }
  function saturation(c) {
    var max = Math.max(c[0], c[1], c[2]);
    var min = Math.min(c[0], c[1], c[2]);
    return max === 0 ? 0 : (max - min) / max;
  }

  /* K-means по пикселям уменьшенного изображения.
   * Фото обрабатывается только в браузере и никуда не загружается. */
  function extractFromImage(image, count, callback) {
    count = count || 5;
    var canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 72;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    var data;
    try {
      data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    } catch (e) {
      return callback(new Error('Не удалось прочитать изображение'));
    }

    var pixels = [];
    var neutral = [];
    for (var i = 0; i < data.length; i += 16) {
      var pixel = [data[i], data[i + 1], data[i + 2]];
      if (data[i + 3] < 128) continue;
      var saturationValue = saturation(pixel);
      var light = luminance(pixel);
      if (saturationValue < 0.08 && (light < 35 || light > 225)) neutral.push(pixel);
      else pixels.push(pixel);
    }
    if (pixels.length < count) pixels = pixels.concat(neutral);
    if (!pixels.length) return callback(new Error('В изображении не удалось найти цвета'));

    /* Начальные центроиды выбираем по принципу максимального расстояния,
     * чтобы не получать несколько почти одинаковых оттенков. */
    var centers = [pixels[0].slice()];
    var sampleStep = Math.max(1, Math.floor(pixels.length / 500));
    while (centers.length < count) {
      var bestPixel = null;
      var bestMinDistance = -1;
      for (var s = 0; s < pixels.length; s += sampleStep) {
        var minDistance = Infinity;
        centers.forEach(function (center) {
          var d = distance(pixels[s], center);
          if (d < minDistance) minDistance = d;
        });
        if (minDistance > bestMinDistance) {
          bestMinDistance = minDistance;
          bestPixel = pixels[s];
        }
      }
      if (!bestPixel) break;
      centers.push(bestPixel.slice());
    }

    for (var iteration = 0; iteration < 9; iteration++) {
      var groups = [];
      for (var g = 0; g < count; g++) groups.push([]);
      pixels.forEach(function (p) {
        var best = 0;
        var bestDistance = Infinity;
        for (var c = 0; c < centers.length; c++) {
          var d = distance(p, centers[c]);
          if (d < bestDistance) { bestDistance = d; best = c; }
        }
        groups[best].push(p);
      });
      groups.forEach(function (group, index) {
        if (!group.length) return;
        var sum = [0, 0, 0];
        group.forEach(function (p) { sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2]; });
        centers[index] = [sum[0] / group.length, sum[1] / group.length, sum[2] / group.length];
      });
    }

    var ranked = centers.map(function (center, index) {
      var size = 0;
      pixels.forEach(function (p) { if (distance(p, center) < 9000) size++; });
      return { center: center, size: size + index * 0.01 };
    });
    ranked.sort(function (a, b) { return b.size - a.size; });

    var uniqueCenters = [];
    ranked.forEach(function (item) {
      var isDuplicate = uniqueCenters.some(function (center) {
        return distance(center, item.center) < 1600;
      });
      if (!isDuplicate) uniqueCenters.push(item.center);
    });

    while (uniqueCenters.length < count) {
      var farthest = null;
      var farthestDistance = -1;
      for (var s2 = 0; s2 < pixels.length; s2 += sampleStep) {
        var min = Infinity;
        uniqueCenters.forEach(function (center) {
          var d = distance(pixels[s2], center);
          if (d < min) min = d;
        });
        if (min > farthestDistance) {
          farthestDistance = min;
          farthest = pixels[s2];
        }
      }
      if (!farthest) break;
      uniqueCenters.push(farthest);
    }

    var result = uniqueCenters.slice(0, count).map(function (center) {
      return rgbToHex(center[0], center[1], center[2]);
    });
    callback(null, result);
  }

  window.extractPalette = function (file, count, callback) {
    if (!file || !file.type || file.type.indexOf('image/') !== 0) {
      return callback(new Error('Выберите файл изображения'));
    }
    var reader = new FileReader();
    reader.onload = function (event) {
      var image = new Image();
      image.onload = function () {
        try {
          extractFromImage(image, count, callback);
        } catch (e) {
          callback(e);
        }
      };
      image.onerror = function () { callback(new Error('Не удалось открыть изображение')); };
      image.src = event.target.result;
    };
    reader.onerror = function () { callback(new Error('Не удалось прочитать файл')); };
    reader.readAsDataURL(file);
  };

  window.rgbToHex = rgbToHex;
})();
