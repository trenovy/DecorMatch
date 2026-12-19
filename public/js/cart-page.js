(function () {
  'use strict';

  window.renderChrome('cart');
  var container = document.getElementById('cart-list');

  function groupHtml(projects, products) {
    var productMap = {};
    products.forEach(function (p) { productMap[p.id] = p; });

    var html = projects.map(function (project) {
      var items = project.items || [];
      var rows = items.map(function (item) {
        var product = productMap[item.productId];
        if (!product) return '';
        var line = product.price * item.quantity;
        return '<div class="line-item">' +
          '<img ' + window.imageAttrs(product.image, product.name, product.color) + ' alt="">' +
          '<div class="grow"><div class="name">' + window.escapeHtml(product.name) + '</div>' +
          '<div class="meta">' + window.escapeHtml(window.label('category', product.category)) +
          ' · ' + item.quantity + ' шт.</div>' +
          (product.description ? '<div class="small muted">' + window.escapeHtml(product.description) + '</div>' : '') + '</div>' +
          '<div class="strong">' + window.formatPrice(line) + '</div></div>';
      }).join('');
      var total = items.reduce(function (sum, item) {
        var p = productMap[item.productId];
        return sum + (p ? p.price * item.quantity : 0);
      }, 0);
      return '<section class="card panel-lg cart-group">' +
        '<div class="inline" style="justify-content:space-between;flex-wrap:wrap;gap:12px">' +
        '<div><span class="badge badge-accent">' + window.escapeHtml(window.label('room', project.room)) + '</span>' +
        '<h3 class="mt-16">' + window.escapeHtml(project.name) + '</h3>' +
        '<div class="meta">' + items.length + ' позиций · ' + window.formatPrice(total) + '</div></div>' +
        '<div class="inline"><a class="btn btn-outline btn-sm" href="/project.html?id=' + encodeURIComponent(project.id) + '">Открыть проект</a>' +
        '<a class="btn btn-ghost btn-sm" href="/export/' + encodeURIComponent(project.id) + '" target="_blank">Экспорт PDF</a></div></div>' +
        (rows || '<p class="muted mt-16">В этом проекте пока нет товаров.</p>') +
        (items.length ? '<div class="mt-24"><h4>Каталог выбранных товаров</h4>' +
          '<div class="grid grid-3 mt-16">' + items.map(function (item) {
            var product = productMap[item.productId];
            return product ? window.renderProductCard(product) : '';
          }).join('') + '</div></div>' : '') +
        '<div class="total-row"><span>Итого по проекту</span><span>' + window.formatPrice(total) + '</span></div>' +
        '</section>';
    }).join('');

    var grand = projects.reduce(function (sum, project) {
      return sum + (project.items || []).reduce(function (s, item) {
        var p = productMap[item.productId];
        return s + (p ? p.price * item.quantity : 0);
      }, 0);
    }, 0);
    return html + '<div class="card panel grand-total"><span>Всего по всем проектам</span>' +
      '<strong>' + window.formatPrice(grand) + '</strong></div>';
  }

  function renderGuest() {
    var items = window.getGuestItems();
    if (!items.length) {
      container.innerHTML = '<div class="card panel center"><h3>Список пуст</h3>' +
        '<p class="muted">Добавьте товары из каталога или войдите, чтобы работать с проектами.</p>' +
        '<a class="btn btn-primary mt-16" href="/catalog.html">Открыть каталог</a>' +
        '<div class="mt-16"><a class="btn btn-outline" href="/login.html">Войти в систему</a></div></div>';
      return;
    }
    window.apiGet('/api/catalog').then(function (data) {
      var productMap = {};
      data.products.forEach(function (p) { productMap[p.id] = p; });
      var rows = items.map(function (item) {
        var product = productMap[item.productId];
        if (!product) return '';
        return '<div class="line-item"><img ' + window.imageAttrs(product.image, product.name, product.color) + ' alt="">' +
          '<div class="grow"><div class="name">' + window.escapeHtml(product.name) + '</div>' +
          '<div class="meta">' + item.quantity + ' шт.</div>' +
          (product.description ? '<div class="small muted">' + window.escapeHtml(product.description) + '</div>' : '') + '</div>' +
          '<div class="strong">' + window.formatPrice(product.price * item.quantity) + '</div>' +
          '<button class="btn btn-ghost btn-sm" data-guest-remove="' + window.escapeHtml(item.productId) + '">✕</button></div>';
      }).join('');
      var total = items.reduce(function (sum, item) {
        return sum + (productMap[item.productId] ? productMap[item.productId].price * item.quantity : 0);
      }, 0);
      container.innerHTML = '<section class="card panel-lg"><h3>Без проекта (гостевой список)</h3>' + rows +
        '<div class="mt-24"><h4>Каталог выбранных товаров</h4><div class="grid grid-3 mt-16">' +
        items.map(function (item) {
          var product = productMap[item.productId];
          return product ? window.renderProductCard(product) : '';
        }).join('') + '</div></div>' +
        '<div class="total-row"><span>Итого</span><span>' + window.formatPrice(total) + '</span></div></section>';
    });
  }

  window.requireMember().then(function (user) {
    if (!user) {
      renderGuest();
      return;
    }
    Promise.all([window.apiGet('/api/projects'), window.apiGet('/api/catalog')]).then(function (results) {
      var projects = results[0].projects;
      var products = results[1].products;
      if (!projects.length) {
        container.innerHTML = '<div class="card panel center"><h3>Проектов пока нет</h3>' +
          '<p class="muted">Создайте проект, чтобы добавлять в него товары.</p>' +
          '<a class="btn btn-primary mt-16" href="/projects.html">Создать проект</a></div>';
        return;
      }
      container.innerHTML = groupHtml(projects, products);
    }).catch(function (err) {
      container.innerHTML = '<div class="error-text">' + window.escapeHtml(err.message) + '</div>';
    });
  });

  container.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-guest-remove]') : null;
    if (!button) return;
    window.removeGuestItem(button.getAttribute('data-guest-remove'));
    renderGuest();
  });
})();
