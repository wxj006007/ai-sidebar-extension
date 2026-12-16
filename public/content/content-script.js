// Content Script：网页上下文采集 + 贴边悬浮按钮（FAB）+ 选中浮窗工具条
// 作为自包含 IIFE 脚本部署（MV3 content_scripts 不支持 ES module）。
// 注意：PAGE_TEXT_MAX_LENGTH / MAX_SELECTION_IMAGES 需与 src/shared/constants.ts 保持一致；
//       SETTINGS_KEY 需与 src/shared/constants.ts 的 STORAGE_KEYS.SETTINGS 保持一致；
//       ASK_SELECTION 等消息 type 字符串需与 src/shared/types.ts 的 MessageType 保持一致。
(function () {
  'use strict';

  // 正文上限保护（防异常超大页面撑爆请求），正常文章全文发送
  var PAGE_TEXT_MAX_LENGTH = 32000;
  // 选中区域最多提取的图片数（与 MAX_SELECTION_IMAGES 同步）
  var MAX_SELECTION_IMAGES = 4;
  // 小于该尺寸的图片视为图标/追踪像素，不提取
  var MIN_IMAGE_SIZE = 60;
  var FAB_TOP_RATIO_KEY = 'fab_top_ratio';
  var SETTINGS_KEY = 'ai_sidebar_settings';

  // 悬浮按钮的中心位置按视口高度存储。
  var FAB_SIZE = 32;          // 贴边按钮宽高
  var FAB_EDGE_GAP = 20;      // 为关闭按钮及焦点轮廓预留空间
  var DRAG_THRESHOLD = 5;     // 超过该位移视为拖拽而非点击
  var DEFAULT_TOP_RATIO = 0.75; // 默认中心位于视口高度 75% 处（偏下）

  // ---------------------------------------------------------------------------
  // 1) 网页上下文采集
  // ---------------------------------------------------------------------------
  /**
   * 归一化空白：连续空格/制表/不换行空格 → 单空格；多个空行 → 两个换行。
   * 正文与选中文字同规则处理，保证 selection 能在正文中被定位（窗口切片用）。
   */
  function normalizeText(s) {
    return s.replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  }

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
    return normalizeText(text).slice(0, PAGE_TEXT_MAX_LENGTH);
  }

  /**
   * 提取选中区域内的图片 URL（绝对地址）：
   * - 兼容懒加载（currentSrc 优先，回退 data-src 等占位属性）
   * - 过滤小图标/追踪像素（以渲染尺寸或 natural 尺寸判断，未加载完成的不过滤）
   * - 去重 + 限量；background 会再抓回压缩为 data URL
   */
  function extractSelectionImages() {
    var urls = [];
    var seen = {};
    try {
      var sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return urls;
      for (var r = 0; r < sel.rangeCount; r++) {
        var frag = sel.getRangeAt(r).cloneContents();
        if (!frag || !frag.querySelectorAll) continue;
        var imgs = frag.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          var img = imgs[i];
          var src =
            img.currentSrc ||
            img.src ||
            img.getAttribute('data-src') ||
            img.getAttribute('data-original') ||
            img.getAttribute('data-lazy-src') ||
            '';
          if (!src || src.indexOf('data:') === 0) continue; // data: 内联图多为占位/图标
          var abs;
          try {
            abs = new URL(src, location.href).href;
          } catch (e) {
            continue;
          }
          if (seen[abs]) continue;
          // 尺寸过滤：naturalWidth 未就绪（0）时按渲染尺寸，都为 0 不过滤
          var w = img.naturalWidth || img.width || 0;
          var h = img.naturalHeight || img.height || 0;
          if ((w > 0 && w < MIN_IMAGE_SIZE) || (h > 0 && h < MIN_IMAGE_SIZE)) continue;
          seen[abs] = true;
          urls.push(abs);
          if (urls.length >= MAX_SELECTION_IMAGES) return urls;
        }
      }
    } catch (e) {
      // 选区异常时静默，返回已收集部分
    }
    return urls;
  }

  function getPageContext() {
    var selection = '';
    try {
      selection = (window.getSelection && window.getSelection().toString()) || '';
      // 与正文同规则归一化，保证选中文字能在正文中被定位（窗口切片用）
      selection = normalizeText(selection);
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
      images: extractSelectionImages(),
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
  // 2) 网页入口。两个控件都放在独立的 Shadow DOM 中，避免继承网页的样式。
  if (window.top !== window.self) return;

  function createHost(id) {
    const host = document.createElement('div');
    host.id = id;
    host.style.cssText = 'all: initial; position: fixed; z-index: 2147483647; direction: ltr;';
    return host;
  }

  const buttonStyle = `
    button {
      box-sizing: border-box;
      margin: 0;
      border: 0;
      padding: 0;
      display: inline-flex;
      justify-content: center;
      align-items: center;
      cursor: pointer;
      user-select: none;
      background: #fff;
      color: #333449;
    }
    button:focus-visible { outline: 2px solid #635bdf; outline-offset: 2px; }
    svg, img { display: block; pointer-events: none; }
    svg {
      width: 16px;
      height: 16px;
      flex: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `;

  const fabHost = createHost('__ai_sidebar_fab_host__');
  fabHost.style.right = '0';
  const fabRoot = fabHost.attachShadow({ mode: 'closed' });
  fabRoot.innerHTML = `
    <style>
      ${buttonStyle}
      .wrap { position: relative; }
      .fab {
        display: flex;
        padding: 4px;
        width: ${FAB_SIZE}px;
        height: ${FAB_SIZE}px;
        border: 1px solid #e6e5f1;
        border-right: 0;
        border-radius: 16px 0 0 16px;
        box-shadow: -2px 2px 10px #211a561c;
        touch-action: none;
        transition: box-shadow .15s, background .15s;
      }
      .fab img { width: 100%; height: 100%; object-fit: contain; }
      .fab:hover, .fab.dragging {
        background: #f6f5ff;
        box-shadow: -2px 2px 12px #352a8d33;
      }
      .fab.dragging { cursor: grabbing; }
      .close {
        position: absolute;
        top: -15px;
        right: 5px;
        width: 18px;
        height: 18px;
        color: #69697c;
        border: 1px solid #e6e5f1;
        border-radius: 50%;
        box-shadow: 0 1px 5px #211a5624;
        opacity: 0;
        pointer-events: none;
        transition: opacity .12s;
      }
      .close svg { width: 11px; height: 11px; stroke-width: 2.2; }
      .close:hover { color: #635bdf; }
      .wrap:hover .close, .wrap:focus-within .close { opacity: 1; pointer-events: auto; }
      @media (hover: none) { .close { opacity: 1; pointer-events: auto; } }
      .wrap .fab.dragging + .close { opacity: 0; pointer-events: none; }
    </style>
    <div class="wrap">
      <button class="fab" type="button" title="AI Sidebar" aria-label="AI Sidebar">
        <img alt="" draggable="false" src="${chrome.runtime.getURL('icons/icon48.png')}">
      </button>
      <button class="close" type="button" title="本次隐藏悬浮按钮，刷新后恢复" aria-label="本次隐藏悬浮按钮，刷新后恢复">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </div>
  `;

  const fab = fabRoot.querySelector('.fab');
  let allowFab = false;
  let dismissed = false;
  let panelOpen = false;
  let panelRevision = 0;
  let topRatio = DEFAULT_TOP_RATIO;
  let drag = null;
  let dragged = false;

  function positionFab(top = topRatio * window.innerHeight - FAB_SIZE / 2) {
    const bottomLimit = window.innerHeight - FAB_SIZE - FAB_EDGE_GAP;
    fabHost.style.top = Math.max(FAB_EDGE_GAP, Math.min(top, bottomLimit)) + 'px';
  }

  // SPA 可能整体替换 body。仅在需要显示按钮时观察挂载点。
  const observer = new MutationObserver(() => {
    if (!fabHost.isConnected) syncFab();
  });

  function syncFab() {
    observer.disconnect();
    if (!allowFab || dismissed || panelOpen) {
      fabHost.remove();
      return;
    }
    observer.observe(document.documentElement, { childList: true });
    if (!document.body) return;
    positionFab();
    if (!fabHost.isConnected) document.body.append(fabHost);
    observer.observe(document.body, { childList: true });
  }

  fab.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    fab.setPointerCapture(event.pointerId);
    drag = { startY: event.clientY, top: fabHost.getBoundingClientRect().top };
    dragged = false;
  });
  fab.addEventListener('pointermove', event => {
    if (!drag || !fab.hasPointerCapture(event.pointerId)) return;
    const delta = event.clientY - drag.startY;
    if (!dragged && Math.abs(delta) <= DRAG_THRESHOLD) return;
    dragged = true;
    fab.classList.add('dragging');
    positionFab(drag.top + delta);
  });
  fab.addEventListener('pointerup', () => {
    drag = null;
    if (!dragged) return;
    fab.classList.remove('dragging');
    topRatio = (fabHost.getBoundingClientRect().top + FAB_SIZE / 2) / window.innerHeight;
    chrome.storage.local.set({ [FAB_TOP_RATIO_KEY]: topRatio });
  });
  fab.addEventListener('pointercancel', () => {
    drag = null;
    fab.classList.remove('dragging');
    positionFab();
  });
  fab.addEventListener('click', event => {
    event.stopPropagation();
    // 拖拽后的 click 仍会触发，键盘激活的 detail 为 0。
    if (dragged && event.detail) return;
    chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
  });
  fabRoot.querySelector('.close').addEventListener('click', event => {
    event.stopPropagation();
    dismissed = true;
    syncFab();
  });

  // 3) 划词工具栏。保留用户触发操作时的选区，供后台读取正文和选区内的图片。
  const toolbarHost = createHost('__ai_sidebar_bubble_host__');
  const toolbar = toolbarHost.attachShadow({ mode: 'closed' });
  toolbar.innerHTML = `
    <style>
      ${buttonStyle}
      .actions {
        display: flex;
        align-items: center;
        padding: 4px;
        gap: 3px;
        background: #fff;
        border: 1px solid #e5e4ef;
        box-shadow: 0 5px 20px #211a5624, 0 1px 4px #211a5612;
        border-radius: 14px;
      }
      button {
        gap: 5px;
        height: 32px;
        padding: 0 10px;
        font: 500 13px/1 system-ui, -apple-system, 'Segoe UI', sans-serif;
        white-space: nowrap;
        border-radius: 10px;
      }
      button:hover { color: #5148c7; background: #f2f1ff; }
      button:focus-visible { outline-offset: 0; }
      .ask { color: white; background: #635bdf; }
      .ask:hover { color: white; background: #554cca; }
      .divider { width: 1px; height: 14px; background: #e6e5ef; }
      .copied { color: #07815e; }
      .copied svg:first-child, .copy:not(.copied) svg:last-of-type { display: none; }
      @media (max-width: 260px) { button { padding: 0 7px; } }
    </style>
    <div class="actions" role="group" aria-label="划词工具栏">
      <button class="ask" type="button" data-action="ASK_SELECTION">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-9l-6 4zM8 10a5 5 0 0 0 8 0"/></svg>
        问 AI
      </button>
      <button type="button" data-action="TRANSLATE_SELECTION">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg>
        翻译
      </button>
      <span class="divider"></span>
      <button class="copy" type="button" data-action="copy">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>
        <span aria-live="polite">复制</span>
      </button>
    </div>
  `;

  const copyButton = toolbar.querySelector('.copy');
  const copyLabel = copyButton.querySelector('span');
  const gap = 8;
  let allowToolbar = false;
  let selection = null;
  let selecting = false;
  let toolbarTimer;

  function hideToolbar() {
    clearTimeout(toolbarTimer);
    if (!selection) return;
    selection = null;
    toolbarHost.remove();
    copyButton.classList.remove('copied');
    copyLabel.textContent = '复制';
  }

  function isEditing(node) {
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    return element?.isContentEditable || element?.closest('input, textarea, select, [role="textbox"]');
  }

  function updateToolbar() {
    hideToolbar();
    const range = window.getSelection();
    if (!range?.rangeCount || range.isCollapsed || !document.body) return;
    if (isEditing(document.activeElement) || isEditing(range.anchorNode) || isEditing(range.focusNode)) return;
    const text = normalizeText(range.toString());
    if (!text) return;
    const rect = range.getRangeAt(0).getBoundingClientRect();
    if (!rect.height || rect.bottom < 0 || rect.top > window.innerHeight) return;

    selection = { text };
    document.body.append(toolbarHost);
    const { width, height } = toolbarHost.getBoundingClientRect();
    const left = rect.left + (rect.width - width) / 2;
    const above = rect.top - height - gap;
    const top = above >= gap ? above : rect.bottom + gap;
    toolbarHost.style.left = Math.max(gap, Math.min(left, window.innerWidth - width - gap)) + 'px';
    toolbarHost.style.top = Math.max(gap, Math.min(top, window.innerHeight - height - gap)) + 'px';
  }

  function scheduleToolbar() {
    if (!allowToolbar || selecting || document.activeElement === toolbarHost) return;
    clearTimeout(toolbarTimer);
    toolbarTimer = setTimeout(updateToolbar, 100);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 普通 HTTP 页面可能没有 Clipboard API。
      const area = document.createElement('textarea');
      area.value = text;
      area.readOnly = true;
      area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
      document.body.append(area);
      area.select();
      try {
        return document.execCommand('copy');
      } finally {
        area.remove();
      }
    }
  }

  toolbar.addEventListener('mousedown', event => event.preventDefault());
  toolbar.addEventListener('click', async event => {
    event.stopPropagation();
    const action = event.target.closest('button')?.dataset.action;
    if (!selection || !action) return;
    const current = selection;
    if (action !== 'copy') {
      hideToolbar();
      chrome.runtime.sendMessage({ type: action, payload: { selection: current.text } });
      return;
    }
    const copied = await copyText(current.text);
    if (current !== selection) return;
    copyButton.classList.toggle('copied', copied);
    copyLabel.textContent = copied ? '已复制' : '复制失败';
    clearTimeout(toolbarTimer);
    toolbarTimer = setTimeout(hideToolbar, 1050);
  });

  toolbar.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const buttons = Array.from(toolbar.querySelectorAll('button'));
    const offset = event.key === 'ArrowLeft' ? -1 : 1;
    const next = (buttons.indexOf(toolbar.activeElement) + offset + buttons.length) % buttons.length;
    buttons[next].focus();
  });

  // 闭合 Shadow DOM 会将事件目标重定向到 host。工具栏上的按下和松开都不触发新划词。
  document.addEventListener('pointerdown', event => {
    if (!allowToolbar || event.target === toolbarHost) return;
    hideToolbar();
    selecting = event.button === 0 && event.target !== fabHost && !isEditing(event.target);
  }, true);
  document.addEventListener('pointerup', () => {
    if (!selecting) return;
    selecting = false;
    scheduleToolbar();
  }, true);
  document.addEventListener('pointercancel', () => { selecting = false; }, true);
  document.addEventListener('selectionchange', scheduleToolbar);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hideToolbar();
  });
  window.addEventListener('scroll', hideToolbar, true);
  window.addEventListener('resize', () => {
    positionFab();
    hideToolbar();
  });

  // 4) 首次读取和后续更新共用一套显示规则。旧设置默认开启两个入口。
  function applySettings(settings) {
    allowFab = settings?.showFab !== false && !settings?.hiddenFabSites?.includes(location.hostname);
    allowToolbar = settings?.showSelectionToolbar !== false;
    if (!allowToolbar) {
      selecting = false;
      hideToolbar();
    }
  }

  function refreshPanelState() {
    if (!allowFab || dismissed || !chrome.runtime?.id) return;
    const revision = ++panelRevision;
    chrome.runtime.sendMessage({ type: 'GET_PANEL_STATE' }).then(state => {
      if (revision !== panelRevision) return;
      panelOpen = state?.open === true;
      syncFab();
    }).catch(() => {
      if (revision !== panelRevision) return;
      panelOpen = false;
      syncFab();
    });
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type !== 'PANEL_STATE') return;
    panelRevision++;
    panelOpen = message.open;
    syncFab();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshPanelState();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) refreshPanelState();
  });

  chrome.storage.local.get([SETTINGS_KEY, FAB_TOP_RATIO_KEY], values => {
    applySettings(values[SETTINGS_KEY]);
    topRatio = values[FAB_TOP_RATIO_KEY] ?? DEFAULT_TOP_RATIO;
    refreshPanelState();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[SETTINGS_KEY]) {
      applySettings(changes[SETTINGS_KEY].newValue);
      refreshPanelState();
    }
    if (changes[FAB_TOP_RATIO_KEY]) topRatio = changes[FAB_TOP_RATIO_KEY].newValue ?? DEFAULT_TOP_RATIO;
    if (changes[SETTINGS_KEY] || changes[FAB_TOP_RATIO_KEY]) syncFab();
  });
})();
