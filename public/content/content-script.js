// Content Script：网页上下文采集 + 悬浮按钮（FAB）快速启动侧边栏
// 作为自包含 IIFE 脚本部署（MV3 content_scripts 不支持 ES module）。
// 注意：PAGE_TEXT_MAX_LENGTH 需与 src/shared/constants.ts 保持一致（当前 2000）。
(function () {
  'use strict';

  var PAGE_TEXT_MAX_LENGTH = 2000;
  var FAB_POSITION_KEY = 'fab_position';
  var DRAG_THRESHOLD = 5; // px

  // ---------------------------------------------------------------------------
  // 1) 网页上下文采集
  // ---------------------------------------------------------------------------
  function getPageContext() {
    var selection = '';
    try {
      selection = (window.getSelection && window.getSelection().toString().trim()) || '';
    } catch (e) {
      selection = '';
    }
    var bodyText = '';
    try {
      bodyText = (document.body && document.body.innerText) || '';
    } catch (e) {
      bodyText = '';
    }
    return {
      selection: selection,
      title: document.title || '',
      url: location.href,
      text: bodyText.slice(0, PAGE_TEXT_MAX_LENGTH),
    };
  }

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (message && message.type === 'GET_PAGE_CONTEXT') {
      sendResponse({ ok: true, context: getPageContext() });
      return true; // 保持通道以异步响应
    }
    return false;
  });

  // ---------------------------------------------------------------------------
  // 2) FAB 悬浮按钮（仅顶层 frame 注入）
  // ---------------------------------------------------------------------------
  if (window.top !== window.self) return;

  var host = null;
  var fab = null;

  function applyPosition(pos) {
    if (!host || !pos) return;
    if (typeof pos.right === 'number') {
      host.style.right = pos.right + 'px';
      host.style.left = 'auto';
    }
    if (typeof pos.bottom === 'number') {
      host.style.bottom = pos.bottom + 'px';
      host.style.top = 'auto';
    }
    if (typeof pos.left === 'number') {
      host.style.left = pos.left + 'px';
      host.style.right = 'auto';
    }
    if (typeof pos.top === 'number') {
      host.style.top = pos.top + 'px';
      host.style.bottom = 'auto';
    }
  }

  function createFAB() {
    if (host && document.body && document.body.contains(host)) return;
    if (!document.body) return;

    host = document.createElement('div');
    host.id = '__ai_sidebar_fab_host__';
    // all: initial 隔离继承样式；fixed 定位；最高 z-index
    host.style.cssText =
      'all: initial; position: fixed; z-index: 2147483647; right: 24px; bottom: 24px;';

    var shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML =
      '<style>' +
      '.fab {' +
      '  width: 48px; height: 48px;' +
      '  border-radius: 50%;' +
      '  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);' +
      '  box-shadow: 0 4px 12px rgba(99, 102, 241, 0.4);' +
      '  cursor: pointer;' +
      '  display: flex; align-items: center; justify-content: center;' +
      '  transition: transform 0.15s, box-shadow 0.15s;' +
      '  user-select: none;' +
      '}' +
      '.fab:hover { transform: scale(1.08); box-shadow: 0 6px 16px rgba(99, 102, 241, 0.5); }' +
      '.fab:active { transform: scale(0.95); }' +
      '.fab svg { width: 22px; height: 22px; color: #fff; }' +
      '</style>' +
      '<div class="fab" title="打开 AI 侧边栏">' +
      '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
      '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" ' +
      'd="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />' +
      '</svg>' +
      '</div>';

    document.body.appendChild(host);
    fab = shadow.querySelector('.fab');

    // 恢复上次位置
    try {
      chrome.storage.local.get([FAB_POSITION_KEY], function (result) {
        if (result && result[FAB_POSITION_KEY]) {
          applyPosition(result[FAB_POSITION_KEY]);
        }
      });
    } catch (e) {
      // storage 不可用时忽略
    }

    bindFABEvents();
  }

  function bindFABEvents() {
    if (!fab || !host) return;

    var dragging = false;
    var moved = false;
    var startX = 0;
    var startY = 0;
    var startRect = null;

    fab.addEventListener('mousedown', function (e) {
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      startRect = host.getBoundingClientRect();
      e.preventDefault();
    });

    document.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      var dx = e.clientX - startX;
      var dy = e.clientY - startY;
      if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
        moved = true;
      }
      var newLeft = startRect.left + dx;
      var newTop = startRect.top + dy;
      // 约束在视口内
      newLeft = Math.max(0, Math.min(window.innerWidth - startRect.width, newLeft));
      newTop = Math.max(0, Math.min(window.innerHeight - startRect.height, newTop));
      host.style.left = newLeft + 'px';
      host.style.top = newTop + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    });

    document.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      if (moved) {
        var rect = host.getBoundingClientRect();
        try {
          chrome.storage.local.set({
            fab_position: { left: rect.left, top: rect.top },
          });
        } catch (e) {
          // 忽略
        }
      }
    });

    fab.addEventListener('click', function (e) {
      // 拖动后松手触发的 click 不响应
      if (moved) {
        moved = false;
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      try {
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
      } catch (err) {
        // 扩展被重载等场景下 sendMessage 可能失败，静默
      }
    });
  }

  // 初次注入
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', createFAB);
  } else {
    createFAB();
  }

  // SPA 路由变化或框架重写 body 时把 FAB 挂回
  function setupObserver() {
    if (!document.body) {
      setTimeout(setupObserver, 100);
      return;
    }
    var observer = new MutationObserver(function () {
      if (!host || !document.body.contains(host)) {
        createFAB();
      }
    });
    observer.observe(document.body, { childList: true });
  }
  setupObserver();
})();
