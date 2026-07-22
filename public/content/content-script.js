// Content Script：网页上下文采集 + 右侧极简触发条（FAB）快速打开侧边栏
// 作为自包含 IIFE 脚本部署（MV3 content_scripts 不支持 ES module）。
// 注意：PAGE_TEXT_MAX_LENGTH 需与 src/shared/constants.ts 保持一致（当前 2000）。
(function () {
  'use strict';

  var PAGE_TEXT_MAX_LENGTH = 2000;
  var SIDE_PANEL_OPEN_KEY = 'side_panel_open';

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
  // 2) 右侧极简触发条（仅顶层 frame 注入）
  // ---------------------------------------------------------------------------
  if (window.top !== window.self) return;

  var host = null;
  var fab = null;
  var hidden = false; // side panel 打开时隐藏

  function createFAB() {
    // 清理旧实例
    if (host && host.parentNode) {
      host.parentNode.removeChild(host);
    }
    host = null;
    fab = null;

    if (!document.body) return;

    host = document.createElement('div');
    host.id = '__ai_sidebar_fab_host__';
    host.style.cssText =
      'all: initial; position: fixed; z-index: 2147483647;' +
      'right: 0; top: 50%; transform: translateY(-50%);' +
      'transition: opacity 0.2s;';

    var shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML =
      '<style>' +
      '.fab {' +
      '  width: 22px; height: 48px;' +
      '  border-radius: 10px 0 0 10px;' +
      '  background: linear-gradient(135deg, rgba(99,102,241,0.88), rgba(139,92,246,0.88));' +
      '  box-shadow: -2px 2px 8px rgba(0,0,0,0.12);' +
      '  cursor: pointer;' +
      '  display: flex; align-items: center; justify-content: center;' +
      '  transition: width 0.2s, background 0.2s, box-shadow 0.2s;' +
      '  user-select: none; -webkit-user-select: none;' +
      '  overflow: hidden;' +
      '}' +
      '.fab:hover {' +
      '  width: 30px;' +
      '  background: linear-gradient(135deg, rgba(99,102,241,1), rgba(139,92,246,1));' +
      '  box-shadow: -3px 3px 12px rgba(99,102,241,0.25);' +
      '}' +
      '.fab:active { transform: scale(0.95); }' +
      '.fab svg { width: 13px; height: 13px; color: #fff; flex-shrink: 0; }' +
      '</style>' +
      '<div class="fab" title="打开 AI 侧边栏">' +
      '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
      '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" ' +
      'd="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />' +
      '</svg>' +
      '</div>';

    document.body.appendChild(host);
    fab = shadow.querySelector('.fab');

    fab.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      try {
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
      } catch (err) {
        // 扩展被重载等场景下 sendMessage 可能失败，静默
      }
    });

    // 检查初始状态：side panel 可能已经打开
    try {
      chrome.storage.local.get([SIDE_PANEL_OPEN_KEY], function (result) {
        if (result && result[SIDE_PANEL_OPEN_KEY] === true) {
          hideFAB();
        }
      });
    } catch (e) {
      // storage 不可用时忽略
    }
  }

  function hideFAB() {
    hidden = true;
    if (host) host.style.opacity = '0';
    setTimeout(function () {
      if (hidden && host) host.style.display = 'none';
    }, 200);
  }

  function showFAB() {
    hidden = false;
    if (host) {
      host.style.display = '';
      host.style.opacity = '1';
    }
  }

  // 监听 side panel 状态变化（由 background 在 port connect/disconnect 时写入）
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    if (!changes[SIDE_PANEL_OPEN_KEY]) return;
    if (changes[SIDE_PANEL_OPEN_KEY].newValue === true) {
      hideFAB();
    } else {
      showFAB();
    }
  });

  // ---------------------------------------------------------------------------
  // 3) 初始注入 + DOM 变化恢复
  // ---------------------------------------------------------------------------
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
    // 观察 documentElement（body被整体替换时也能感知）
    var observer = new MutationObserver(function () {
      if (!host || !document.body || !document.body.contains(host)) {
        createFAB();
        if (hidden) hideFAB(); // 恢复隐藏状态
      }
    });
    observer.observe(document.documentElement, { childList: true });
    if (document.body) {
      observer.observe(document.body, { childList: true });
    }
  }
  setupObserver();
})();
