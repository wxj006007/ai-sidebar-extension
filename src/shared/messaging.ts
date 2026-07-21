import { ExtensionMessage, MessageType } from './types';

export function sendMessageToTab(tabId: number, message: ExtensionMessage): Promise<any> {
  return chrome.tabs.sendMessage(tabId, message);
}

export function sendMessageToBackground(message: ExtensionMessage): Promise<any> {
  return chrome.runtime.sendMessage(message);
}

export function onMessage(
  callback: (message: ExtensionMessage, sender: chrome.runtime.MessageSender) => any
) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const result = callback(message, sender);
    if (result instanceof Promise) {
      result.then(sendResponse);
      return true; // keep channel open for async response
    }
    return false;
  });
}
