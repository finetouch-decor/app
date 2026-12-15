/* Menu gaveta, tabelas com rolagem interna e navegacao que permanece no app instalado.
   Nao altera dados nem chamadas de API. */
(function () {
  var MQ = window.matchMedia('(max-width: 900px)');

  function inStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function sameOrigin(url) {
    try {
      return new URL(url, window.location.href).origin === window.location.origin;
    } catch (e) {
      return false;
    }
  }

  function keepInsideApp() {
    if (!inStandalone()) return;
    var origOpen = window.open;
    window.open = function (url, target, features) {
      if (url && sameOrigin(url)) {
        window.location.href = new URL(url, window.location.href).href;
        return null;
      }
      return origOpen.call(window, url, target, features);
    };
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || !a.href || !sameOrigin(a.href)) return;
      if (a.target === '_blank' || a.target === '_new') {
        e.preventDefault();
        window.location.href = a.href;
      }
    }, true);
  }

  function isNavOverlay(el) {
    var oc = el.getAttribute('onclick') || '';
    return /toggleMenu|closeSidebar|toggleSidebar/.test(oc);
  }

  function setupNav() {
    var sidebar = document.querySelector('aside.sidebar, .sidebar');
    if (!sidebar) return;

    var existingOverlay = null;
    document.querySelectorAll('.overlay').forEach(function (el) {
      if (isNavOverlay(el)) existingOverlay = el;
    });

    var overlay = existingOverlay;
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'ft-nav-overlay';
      document.body.appendChild(overlay);
    }

    function sync() {
      var open = sidebar.classList.contains('open');
      overlay.classList.toggle('open', open);
      document.body.classList.toggle('ft-nav-open', open);
    }
    function openNav() {
      sidebar.classList.add('open');
      sync();
    }
    function closeNav() {
      sidebar.classList.remove('open');
      if (existingOverlay) existingOverlay.classList.remove('open');
      sync();
    }

    overlay.addEventListener('click', function () {
      closeNav();
    });

    var already = document.querySelector('.menu-btn, .ft-menu-btn, [aria-label="Abrir menu"], [aria-label="Menu"]');
    if (already) {
      already.addEventListener('click', function () {
        setTimeout(sync, 0);
      });
    } else {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ft-menu-btn';
      btn.setAttribute('aria-label', 'Abrir menu');
      btn.textContent = '\u2630';
      btn.addEventListener('click', function () {
        if (sidebar.classList.contains('open')) closeNav();
        else openNav();
      });
      var topbar = document.querySelector('.topbar');
      var header = document.querySelector('.page-header');
      if (topbar) {
        topbar.insertBefore(btn, topbar.firstChild);
      } else if (header) {
        header.insertBefore(btn, header.firstChild);
      } else {
        var bar = document.createElement('div');
        bar.className = 'ft-mobile-bar';
        var title = document.createElement('strong');
        title.textContent = (document.title || 'FineTouch').replace(/^Fine Touch\s*[—\-]\s*/, '');
        bar.appendChild(btn);
        bar.appendChild(title);
        var host = document.querySelector('.main, main, .app');
        if (host) host.insertBefore(bar, host.firstChild);
        else document.body.insertBefore(bar, document.body.firstChild);
      }
    }

    sidebar.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', closeNav);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeNav();
    });

    if (!MQ.matches) closeNav();
    MQ.addEventListener('change', function (ev) {
      if (!ev.matches) closeNav();
    });
  }

  function wrapTable(table) {
    if (!table || table.dataset.ftWrapped) return;
    if (table.closest('.ft-hscroll, .tbl-wrap, .proposal-doc, .print-overlay, .cal-scroll')) return;
    var parent = table.parentNode;
    if (!parent) return;
    var wrap = document.createElement('div');
    wrap.className = 'ft-hscroll';
    parent.insertBefore(wrap, table);
    wrap.appendChild(table);
    table.dataset.ftWrapped = '1';
  }

  function wrapAll() {
    document.querySelectorAll('table').forEach(wrapTable);
  }

  function boot() {
    setupNav();
    wrapAll();
    keepInsideApp();
    if (window.MutationObserver && document.body) {
      var pending = false;
      var obs = new MutationObserver(function () {
        if (pending) return;
        pending = true;
        requestAnimationFrame(function () {
          pending = false;
          wrapAll();
        });
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
