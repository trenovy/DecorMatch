(function () {
  'use strict';

  function request(path, options) {
    options = options || {};
    var init = {
      method: options.method || 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'same-origin'
    };
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    return fetch(path, init).then(function (response) {
      return response.json().catch(function () {
        return { ok: false, error: 'Сервер вернул некорректный ответ' };
      }).then(function (data) {
        if (!response.ok || (data && data.ok === false)) {
          var error = new Error((data && data.error) || ('HTTP ' + response.status));
          error.status = response.status;
          error.data = data;
          throw error;
        }
        return data;
      });
    });
  }

  window.api = request;
  window.apiGet = function (path, params) {
    var query = params ? Object.keys(params)
      .filter(function (k) { return params[k] !== undefined && params[k] !== '' && params[k] !== null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); })
      .join('&') : '';
    return request(path + (query ? '?' + query : ''));
  };
  window.apiPost = function (path, body) { return request(path, { method: 'POST', body: body || {} }); };
  window.apiPut = function (path, body) { return request(path, { method: 'PUT', body: body || {} }); };
  window.apiDelete = function (path) { return request(path, { method: 'DELETE' }); };
})();
