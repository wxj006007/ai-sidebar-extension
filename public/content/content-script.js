// Content Script：网页上下文采集 + 圆形悬浮按钮（FAB）快速打开侧边栏
// 作为自包含 IIFE 脚本部署（MV3 content_scripts 不支持 ES module）。
// 注意：PAGE_TEXT_MAX_LENGTH 需与 src/shared/constants.ts 保持一致（当前 32000）；
//       SETTINGS_KEY 需与 src/shared/constants.ts 的 STORAGE_KEYS.SETTINGS 保持一致。
(function () {
  'use strict';

  // 正文上限保护（防异常超大页面撑爆请求），正常文章全文发送
  var PAGE_TEXT_MAX_LENGTH = 32000;
  var SIDE_PANEL_OPEN_KEY = 'side_panel_open';
  var FAB_TOP_RATIO_KEY = 'fab_top_ratio';
  var SETTINGS_KEY = 'ai_sidebar_settings';

  // FAB 规格（截图规格：右下角圆形图标）
  var FAB_SIZE = 40;          // 圆形直径
  var FAB_RIGHT = 16;         // 距右边缘距离
  var FAB_EDGE_GAP = 12;      // 距视口上/下边缘最小距离
  var DRAG_THRESHOLD = 5;     // 超过该位移视为拖拽而非点击
  var DEFAULT_TOP_RATIO = 0.75; // 默认圆心位于视口高度 75% 处（偏下）

  // ---------------------------------------------------------------------------
  // 1) 网页上下文采集
  // ---------------------------------------------------------------------------
  /**
   * 智能提取页面正文：优先 article/main/[role=main] 主内容容器，
   * 克隆后剔除导航、页脚、脚本等噪音节点，再压缩空白。
   * 只用语义化选择器，不猜 class，避免误删正文。
   */
  function extractMainText() {
    var root =
      document.querySelector('article') ||
      document.querySelector('main') ||
      document.querySelector('[role="main"]') ||
      document.body;
    if (!root) return '';
    var clone = root.cloneNode(true);
    var noisy = clone.querySelectorAll(
      'script,style,noscript,iframe,svg,canvas,template,' +
      'nav,footer,header,aside,form,' +
      '[role="navigation"],[role="banner"],[role="contentinfo"],[role="search"],[aria-hidden="true"]'
    );
    for (var i = 0; i < noisy.length; i++) {
      if (noisy[i].parentNode) noisy[i].parentNode.removeChild(noisy[i]);
    }
    var text = clone.textContent || '';
    // 压缩连续空格与空行，保留段落结构
    text = text.replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
    return text.slice(0, PAGE_TEXT_MAX_LENGTH);
  }

  function getPageContext() {
    var selection = '';
    try {
      selection = (window.getSelection && window.getSelection().toString()) || '';
      // 与正文同规则归一化，保证选中文字能在正文中被定位（窗口切片用）
      selection = selection.replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
    } catch (e) {
      selection = '';
    }
    var mainText = '';
    try {
      mainText = extractMainText();
    } catch (e) {
      mainText = '';
    }
    return {
      selection: selection,
      title: document.title || '',
      url: location.href,
      text: mainText,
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
  // 2) 圆形悬浮按钮（仅顶层 frame 注入）
  // ---------------------------------------------------------------------------
  if (window.top !== window.self) return;

  var host = null;
  var fab = null;
  var hidden = false;              // side panel 打开时隐藏
  var siteBlocked = false;         // 当前站点被用户通过小叉叉隐藏
  var topRatio = DEFAULT_TOP_RATIO; // 圆心纵向位置（相对视口高度比例）
  var suppressClick = false;       // 拖拽结束后抑制一次 click

  function clampCenterY(centerY) {
    var h = window.innerHeight;
    return Math.min(
      Math.max(centerY, FAB_EDGE_GAP + FAB_SIZE / 2),
      h - FAB_EDGE_GAP - FAB_SIZE / 2
    );
  }

  function applyPosition() {
    if (!host) return;
    var centerY = clampCenterY(topRatio * window.innerHeight);
    host.style.top = (centerY - FAB_SIZE / 2) + 'px';
  }

  function savePosition() {
    try {
      var data = {};
      data[FAB_TOP_RATIO_KEY] = topRatio;
      chrome.storage.local.set(data);
    } catch (e) {
      // storage 不可用时忽略
    }
  }

  /** 当前站点是否在悬浮窗隐藏列表中 */
  function isCurrentSiteBlocked(cb) {
    try {
      chrome.storage.local.get([SETTINGS_KEY], function (result) {
        var settings = result && result[SETTINGS_KEY];
        var list = (settings && settings.hiddenFabSites) || [];
        cb(list.indexOf(location.hostname) !== -1);
      });
    } catch (e) {
      cb(false);
    }
  }

  function destroyFAB() {
    if (host && host.parentNode) {
      host.parentNode.removeChild(host);
    }
    host = null;
    fab = null;
  }

  /** 点击小叉叉：当前站点不再显示悬浮窗 */
  function hideOnThisSite() {
    siteBlocked = true;
    if (host && fab) {
      fab.classList.add('closing');
      var target = host;
      setTimeout(function () {
        if (host === target) destroyFAB();
      }, 180);
    }
    try {
      chrome.runtime.sendMessage({
        type: 'HIDE_FAB_ON_SITE',
        payload: { hostname: location.hostname },
      });
    } catch (e) {
      // 扩展被重载等场景下 sendMessage 可能失败，静默
    }
  }

  function createFAB() {
    // 站点被隐藏时不创建
    isCurrentSiteBlocked(function (blocked) {
      siteBlocked = blocked;
      if (blocked) {
        destroyFAB();
        return;
      }
      doCreateFAB();
    });
  }

  function doCreateFAB() {
    // 清理旧实例
    destroyFAB();

    if (!document.body) return;

    host = document.createElement('div');
    host.id = '__ai_sidebar_fab_host__';
    host.style.cssText =
      'all: initial; position: fixed; z-index: 2147483647;' +
      'right: ' + FAB_RIGHT + 'px; top: 0;' +
      'visibility: hidden;' + // 位置就绪前隐藏，避免闪烁
      'transition: opacity 0.2s;';

    var shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML =
      '<style>' +
      '.fab-wrap { position: relative; }' +
      '.fab {' +
      '  width: ' + FAB_SIZE + 'px; height: ' + FAB_SIZE + 'px;' +
      '  border-radius: 50%;' +
      '  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);' +
      '  box-shadow: 0 2px 10px rgba(99,102,241,0.35), 0 1px 3px rgba(0,0,0,0.12);' +
      '  cursor: pointer;' +
      '  display: flex; align-items: center; justify-content: center;' +
      '  transition: transform 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease;' +
      '  user-select: none; -webkit-user-select: none;' +
      '  touch-action: none;' + // 允许 pointer 拖拽而非滚动页面
      '}' +
      '.fab:hover {' +
      '  transform: scale(1.08);' +
      '  box-shadow: 0 4px 16px rgba(99,102,241,0.45), 0 2px 6px rgba(0,0,0,0.15);' +
      '}' +
      '.fab.dragging {' +
      '  cursor: grabbing;' +
      '  transform: scale(1.05);' +
      '  box-shadow: 0 6px 20px rgba(99,102,241,0.5), 0 3px 8px rgba(0,0,0,0.18);' +
      '  transition: none;' + // 拖拽跟手，不要过渡
      '}' +
      '.fab.closing {' +
      '  transform: scale(0);' +
      '  opacity: 0;' +
      '}' +
      '.fab svg { width: 20px; height: 20px; color: #fff; flex-shrink: 0; pointer-events: none; }' +
      // 左下角小叉叉：悬停时出现
      '.fab-close {' +
      '  position: absolute; left: -6px; bottom: -4px;' +
      '  width: 16px; height: 16px; border-radius: 50%;' +
      '  background: #fff; border: 1px solid #e5e7eb;' +
      '  box-shadow: 0 1px 4px rgba(0,0,0,0.18);' +
      '  display: flex; align-items: center; justify-content: center;' +
      '  cursor: pointer; padding: 0;' +
      '  opacity: 0; transform: scale(0.6);' +
      '  transition: opacity 0.15s ease, transform 0.15s ease;' +
      '}' +
      '.fab-wrap:hover .fab-close { opacity: 1; transform: scale(1); }' +
      '.fab-close:hover { background: #fef2f2; border-color: #fecaca; }' +
      '.fab-close svg { width: 9px; height: 9px; color: #6b7280; pointer-events: none; }' +
      '.fab-close:hover svg { color: #ef4444; }' +
      '</style>' +
      '<div class="fab-wrap">' +
      '<div class="fab" title="打开 AI 侧边栏（可上下拖拽）">' +
      '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
      '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" ' +
      'd="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />' +
      '</svg>' +
      '</div>' +
      '<button class="fab-close" title="不在此页面显示">' +
      '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
      '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M6 18L18 6M6 6l12 12" />' +
      '</svg>' +
      '</button>' +
      '</div>';

    document.body.appendChild(host);
    fab = shadow.querySelector('.fab');
    var closeBtn = shadow.querySelector('.fab-close');

    // ---- 垂直拖拽 + 点击区分手势 ----
    var startY = null;
    var startTop = 0;
    var dragging = false;

    fab.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      startY = e.clientY;
      startTop = host.getBoundingClientRect().top;
      dragging = false;
      try {
        fab.setPointerCapture(e.pointerId);
      } catch (err) {
        // 某些环境下 capture 失败，退化为仅点击
      }
    });

    fab.addEventListener('pointermove', function (e) {
      if (startY === null) return;
      var dy = e.clientY - startY;
      if (!dragging && Math.abs(dy) > DRAG_THRESHOLD) {
        dragging = true;
        fab.classList.add('dragging');
      }
      if (dragging) {
        var h = window.innerHeight;
        var newTop = Math.min(
          Math.max(startTop + dy, FAB_EDGE_GAP),
          h - FAB_EDGE_GAP - FAB_SIZE
        );
        host.style.top = newTop + 'px';
      }
    });

    function endDrag(e) {
      if (startY === null) return;
      if (dragging) {
        var rect = host.getBoundingClientRect();
        topRatio = (rect.top + FAB_SIZE / 2) / window.innerHeight;
        savePosition();
        suppressClick = true; // 阻止紧随其后的 click 触发打开
      }
      dragging = false;
      startY = null;
      fab.classList.remove('dragging');
    }

    fab.addEventListener('pointerup', endDrag);
    fab.addEventListener('pointercancel', function () {
      dragging = false;
      startY = null;
      fab.classList.remove('dragging');
    });

    fab.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
      } catch (err) {
        // 扩展被重载等场景下 sendMessage 可能失败，静默
      }
    });

    // 小叉叉：阻止冒泡与拖拽，点击后本站隐藏
    closeBtn.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
    });
    closeBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      hideOnThisSite();
    });

    // 读取记忆位置后定位并显示；同时检查 side panel 是否已打开
    try {
      chrome.storage.local.get([FAB_TOP_RATIO_KEY, SIDE_PANEL_OPEN_KEY], function (result) {
        if (result && typeof result[FAB_TOP_RATIO_KEY] === 'number') {
          topRatio = result[FAB_TOP_RATIO_KEY];
        }
        applyPosition();
        if (host) host.style.visibility = 'visible';
        if (result && result[SIDE_PANEL_OPEN_KEY] === true) {
          hideFAB();
        }
      });
    } catch (e) {
      applyPosition();
      if (host) host.style.visibility = 'visible';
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

  // 监听存储变化：side panel 开合、FAB 位置同步、站点隐藏列表增删
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    if (changes[SIDE_PANEL_OPEN_KEY]) {
      if (changes[SIDE_PANEL_OPEN_KEY].newValue === true) {
        hideFAB();
      } else {
        showFAB();
      }
    }
    // 其他页面拖拽保存位置后，本页同步（保持各页面位置一致）
    if (changes[FAB_TOP_RATIO_KEY] && typeof changes[FAB_TOP_RATIO_KEY].newValue === 'number') {
      topRatio = changes[FAB_TOP_RATIO_KEY].newValue;
      applyPosition();
    }
    // 设置面板恢复/新增隐藏站点时实时响应
    if (changes[SETTINGS_KEY]) {
      var newSettings = changes[SETTINGS_KEY].newValue || {};
      var list = newSettings.hiddenFabSites || [];
      var blocked = list.indexOf(location.hostname) !== -1;
      if (blocked && !siteBlocked) {
        siteBlocked = true;
        destroyFAB();
      } else if (!blocked && siteBlocked) {
        siteBlocked = false;
        createFAB();
      }
    }
  });

  // 视口尺寸变化时按比例重新定位
  window.addEventListener('resize', applyPosition);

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
      if (siteBlocked) return; // 本站已隐藏，不重建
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
