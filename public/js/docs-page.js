(function () {
  'use strict';
  window.renderChrome('docs');

  window.apiGet('/api/plugin-docs').then(function (data) {
    document.getElementById('api-endpoints').innerHTML = data.endpoints.map(function (endpoint) {
      return '<tr><td><code>' + window.escapeHtml(endpoint.method) + '</code></td>' +
        '<td><code>' + window.escapeHtml(endpoint.path) + '</code></td>' +
        '<td>' + window.escapeHtml(endpoint.description) + '</td></tr>';
    }).join('');
    document.getElementById('manifest-example').textContent = JSON.stringify(data.manifestExample, null, 2);
  }).catch(function (err) {
    document.getElementById('manifest-example').textContent = err.message;
  });
})();
