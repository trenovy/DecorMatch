/* DecorMatch 360° viewer: equirectangular 2:1 panorama → first-person view.
 * Drag / arrows look around, wheel and buttons change the field of view.
 * WebGL is used when available; a 2D canvas fallback keeps the viewer working
 * on machines without a GPU context. */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var DEG = Math.PI / 180;

  var VERTEX = [
    'attribute vec2 a_pos;',
    'void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }'
  ].join('\n');

  var FRAGMENT = [
    'precision mediump float;',
    'uniform sampler2D u_tex;',
    'uniform vec2 u_res;',
    'uniform float u_yaw;',
    'uniform float u_pitch;',
    'uniform float u_fov;',
    'const float PI = 3.141592653589793;',
    'const float TWO_PI = 6.283185307179586;',
    'void main() {',
    '  vec2 p = (gl_FragCoord.xy / u_res) * 2.0 - 1.0;',
    '  p.x *= u_res.x / u_res.y;',
    '  float halfFov = tan(radians(u_fov) * 0.5);',
    '  vec3 dir = normalize(vec3(p.x * halfFov, p.y * halfFov, -1.0));',
    '  float cy = cos(u_yaw), sy = sin(u_yaw);',
    '  dir = vec3(cy * dir.x + sy * dir.z, dir.y, -sy * dir.x + cy * dir.z);',
    '  float cp = cos(u_pitch), sp = sin(u_pitch);',
    '  dir = vec3(dir.x, cp * dir.y - sp * dir.z, sp * dir.y + cp * dir.z);',
    '  float lon = atan(dir.x, -dir.z);',
    '  float lat = asin(clamp(dir.y, -1.0, 1.0));',
    '  vec2 uv = vec2(lon / TWO_PI + 0.5, 0.5 - lat / PI);',
    '  gl_FragColor = texture2D(u_tex, uv);',
    '}'
  ].join('\n');

  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('PanoViewer shader:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error('Не удалось загрузить панораму')); };
      image.src = src;
    });
  }

  function mount(container, src, options) {
    options = options || {};
    var canvas = document.createElement('canvas');
    canvas.className = 'pano-canvas';
    canvas.setAttribute('aria-label', 'Интерактивный 360-просмотр комнаты');
    container.appendChild(canvas);

    var yaw = Number(options.yaw) || 0;
    var pitch = Number(options.pitch) || 0;
    var fov = Number(options.fov) || 78;
    var image = null;
    var gl = null;
    var program = null;
    var texture = null;
    var uniforms = null;
    var ctx2d = null;
    var raf = 0;
    var destroyed = false;
    var drag = null;

    try { gl = canvas.getContext('webgl', { alpha: false, antialias: false }); } catch (e) { gl = null; }
    if (!gl) ctx2d = canvas.getContext('2d');

    if (gl) {
      var vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
      var fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
      if (vertex && fragment) {
        program = gl.createProgram();
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          console.warn('PanoViewer link:', gl.getProgramInfoLog(program));
          gl.deleteProgram(program);
          program = null;
        } else {
          gl.useProgram(program);
          var buffer = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
          var position = gl.getAttribLocation(program, 'a_pos');
          gl.enableVertexAttribArray(position);
          gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
          texture = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          uniforms = {
            res: gl.getUniformLocation(program, 'u_res'),
            yaw: gl.getUniformLocation(program, 'u_yaw'),
            pitch: gl.getUniformLocation(program, 'u_pitch'),
            fov: gl.getUniformLocation(program, 'u_fov'),
            tex: gl.getUniformLocation(program, 'u_tex')
          };
          gl.uniform1i(uniforms.tex, 0);
        }
      }
      if (!program) {
        gl = null;
        ctx2d = canvas.getContext('2d');
      }
    }

    function resize() {
      var width = Math.max(1, container.clientWidth || window.innerWidth);
      var height = Math.max(1, container.clientHeight || window.innerHeight);
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
    }

    function draw2d() {
      if (!ctx2d || !image || !canvas.width) return;
      var w = canvas.width;
      var h = canvas.height;
      var fovH = fov * (w / h) * DEG;
      var fovV = fov * DEG;
      var sw = Math.max(1, Math.min(image.width, image.width * fovH / TAU));
      var sh = Math.max(1, Math.min(image.height, image.height * fovV / Math.PI));
      var sx = clamp(((yaw / TAU + 0.5) * image.width - sw / 2), 0, image.width - sw);
      var sy = clamp(((0.5 - pitch / Math.PI) * image.height - sh / 2), 0, image.height - sh);
      ctx2d.drawImage(image, sx, sy, sw, sh, 0, 0, w, h);
    }

    function draw() {
      if (destroyed) return;
      if (gl && program && image) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.uniform2f(uniforms.res, canvas.width, canvas.height);
        gl.uniform1f(uniforms.yaw, yaw);
        gl.uniform1f(uniforms.pitch, pitch);
        gl.uniform1f(uniforms.fov, fov);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else {
        draw2d();
      }
      raf = window.requestAnimationFrame(draw);
    }

    function setSource(src) {
      return loadImage(src).then(function (loaded) {
        image = loaded;
        resize();
        return true;
      });
    }

    function rotate(dx, dy) {
      yaw -= Number(dx) * 0.004;
      pitch = clamp(pitch - Number(dy) * 0.004, -1.25, 1.25);
    }

    function zoom(delta) {
      fov = clamp(fov + Number(delta), 38, 100);
    }

    function onPointerDown(event) {
      if (event.button && event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture && canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('dragging');
    }

    function onPointerMove(event) {
      if (!drag) return;
      rotate(event.clientX - drag.x, event.clientY - drag.y);
      drag.x = event.clientX;
      drag.y = event.clientY;
    }

    function onPointerUp() {
      drag = null;
      canvas.classList.remove('dragging');
    }

    function onWheel(event) {
      event.preventDefault();
      zoom(event.deltaY < 0 ? -3 : 3);
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', resize);

    resize();
    if (src) setSource(src).catch(function (error) { console.warn(error.message); });
    raf = window.requestAnimationFrame(draw);

    return {
      canvas: canvas,
      setSource: setSource,
      rotate: rotate,
      zoom: zoom,
      getMode: function () { return gl ? 'webgl' : 'canvas'; },
      getAngles: function () { return { yaw: yaw, pitch: pitch, fov: fov }; },
      destroy: function () {
        destroyed = true;
        window.cancelAnimationFrame(raf);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas.removeEventListener('wheel', onWheel);
        window.removeEventListener('resize', resize);
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      }
    };
  }

  window.PanoViewer = { mount: mount };
})();
