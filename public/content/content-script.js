// Content Script：网页上下文采集
// 作为自包含 IIFE 脚本部署（MV3 content_scripts 不支持 ES module）。
// 注意：PAGE_TEXT_MAX_LENGTH 需与 src/shared/constants.ts 保持一致（当前 2000）。
(function () {
  'use strict';

  var PAGE_TEXT_MAX_LENGTH = 2000;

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
})();
