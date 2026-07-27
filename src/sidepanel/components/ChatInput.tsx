import React, { useState, useRef, useEffect } from 'react';
import { useChat } from '../context/ChatContext';
import ModelSwitcher from './ModelSwitcher';
import { blobToCompressedDataUrl } from '../../shared/image-utils';
import { MAX_IMAGES_PER_MESSAGE } from '../../shared/constants';

interface Props {
  onOpenSettings: () => void;
}

/** 输入框空态最小高度（约两行，对齐主流 AI 产品比例） */
const MIN_TEXTAREA_HEIGHT = 60;
/** 输入框最大高度，超出后内部滚动 */
const MAX_TEXTAREA_HEIGHT = 160;

export default function ChatInput({ onOpenSettings }: Props) {
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [imageError, setImageError] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageErrorTimer = useRef<number | null>(null);
  const {
    sendMessage,
    stopGeneration,
    state,
    clearPendingContext,
    removeContextImage,
    attachCurrentPage,
    isConfigured,
    clearRestoredInput,
  } = useChat();
  const isGenerating = state.generationStatus === 'generating';
  const pendingContext = state.pendingContext;
  const contextImages = pendingContext?.images || [];
  const totalImages = contextImages.length + images.length;
  const canSubmit = !!text.trim() || totalImages > 0;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!text) {
      // 空态固定为最小高度：不经过 scrollHeight 测量，
      // 避免空内容时浏览器返回异常值导致高度漂移
      el.style.height = `${MIN_TEXTAREA_HEIGHT}px`;
      return;
    }
    // 非空：先归零再测量（scrollHeight 始终 ≥ clientHeight，
    // 用 'auto' 重置无法收缩到真实内容高度），随内容增长至上限后内部滚动
    el.style.height = '0px';
    el.style.height = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT) + 'px';
  }, [text]);

  // 右键带上下文进来时自动聚焦输入框
  useEffect(() => {
    if (pendingContext) {
      textareaRef.current?.focus();
    }
  }, [pendingContext]);

  // 回滚用户消息后恢复原文（含图片）到输入框，便于修正重发
  useEffect(() => {
    if (state.restoredInput != null) {
      setText(state.restoredInput);
      if (state.restoredImages?.length) {
        setImages((prev) => [...state.restoredImages!, ...prev].slice(0, MAX_IMAGES_PER_MESSAGE));
      }
      clearRestoredInput();
      textareaRef.current?.focus();
    }
  }, [state.restoredInput, state.restoredImages, clearRestoredInput]);

  /** 图片条报错提示（超限/无法解码等），2.5s 自动消失 */
  const showImageError = (msg: string) => {
    setImageError(msg);
    if (imageErrorTimer.current) window.clearTimeout(imageErrorTimer.current);
    imageErrorTimer.current = window.setTimeout(() => setImageError(''), 2500);
  };

  /** 压缩并追加图片文件；超量/失败逐张给反馈 */
  const addImageFiles = async (files: File[]) => {
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (!imageFiles.length) return;
    const room = MAX_IMAGES_PER_MESSAGE - contextImages.length - images.length;
    if (room <= 0) {
      showImageError(`最多附加 ${MAX_IMAGES_PER_MESSAGE} 张图片`);
      return;
    }
    const accepted = imageFiles.slice(0, room);
    if (imageFiles.length > room) {
      showImageError(`最多附加 ${MAX_IMAGES_PER_MESSAGE} 张图片，已截断`);
    }
    const results = await Promise.all(accepted.map(blobToCompressedDataUrl));
    const ok = results.filter((u): u is string => !!u);
    if (ok.length < accepted.length) {
      showImageError('部分图片无法处理，已跳过');
    }
    if (ok.length) setImages((prev) => [...prev, ...ok]);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (!files.length) return; // 无图：走默认文本粘贴
    e.preventDefault();
    // 图文混合粘贴：图片进图片条，文本手动并入输入框
    const pastedText = e.clipboardData.getData('text');
    if (pastedText) setText((prev) => prev + pastedText);
    void addImageFiles(files);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // 允许重复选择同一文件
    void addImageFiles(files);
  };

  const handleSubmit = () => {
    if (isGenerating) {
      stopGeneration();
      return;
    }
    if (!canSubmit) return;
    sendMessage(text, images);
    setText(''); // 高度由上面的 effect 统一归零重测，无需手动重置
    setImages([]);
    setImageError('');
  };

  const handleAttachPage = async () => {
    setAttaching(true);
    await attachCurrentPage();
    setAttaching(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const placeholder = isGenerating
    ? 'AI 正在回复...'
    : isConfigured
    ? '输入消息，可粘贴图片...'
    : '请先在设置中配置 API';

  return (
    <div className="p-3 pt-1 bg-gray-50">
      <div className="rounded-2xl border border-gray-200 bg-white shadow-sm transition-shadow focus-within:border-primary-300 focus-within:ring-2 focus-within:ring-primary-100">
        {pendingContext && (
          <div className="mx-2 mt-2 rounded-lg bg-primary-50 border border-primary-100 px-2.5 py-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium text-primary-700">
                  {pendingContext.selection
                    ? '已选中网页片段'
                    : contextImages.length
                    ? '已选中网页图片'
                    : '已附带当前页面（将发送正文）'}
                </p>
                {pendingContext.selection && (
                  <p className="text-xs text-gray-600 line-clamp-2 mt-0.5">
                    {pendingContext.selection}
                  </p>
                )}
                {contextImages.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {contextImages.map((url, i) => (
                      <div key={i} className="relative group/img">
                        <img
                          src={url}
                          alt={`网页图片 ${i + 1}`}
                          className="w-12 h-12 object-cover rounded-md border border-primary-100 bg-white"
                        />
                        <button
                          onClick={() => removeContextImage(i)}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-gray-700 text-white items-center justify-center hidden group-hover/img:flex"
                          title="移除图片"
                        >
                          <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {pendingContext.title && (
                  <p className="text-[10px] text-gray-400 truncate mt-0.5">
                    来源: {pendingContext.title}
                  </p>
                )}
              </div>
              <button
                onClick={clearPendingContext}
                className="shrink-0 p-0.5 text-gray-400 hover:text-red-500 transition-colors"
                title="移除上下文"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}
        {images.length > 0 && (
          <div className="mx-2 mt-2 flex flex-wrap gap-1.5">
            {images.map((url, i) => (
              <div key={i} className="relative group/img">
                <img
                  src={url}
                  alt={`待发送图片 ${i + 1}`}
                  className="w-12 h-12 object-cover rounded-md border border-gray-200 bg-gray-50"
                />
                <button
                  onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                  className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-gray-700 text-white items-center justify-center hidden group-hover/img:flex"
                  title="移除图片"
                >
                  <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}
        {imageError && (
          <p className="mx-3 mt-1.5 text-[11px] text-red-500">{imageError}</p>
        )}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={placeholder}
          disabled={isGenerating}
          className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-sm focus:outline-none disabled:text-gray-400 min-h-[60px] max-h-[160px]"
          rows={1}
        />
        <div className="flex items-center justify-between gap-2 pl-2 pr-2 pb-2">
          <div className="flex items-center gap-1 min-w-0">
            <ModelSwitcher onOpenSettings={onOpenSettings} />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isGenerating}
              className="flex items-center gap-1 px-2 py-1 rounded-full text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 transition-colors"
              title="附加图片（也可直接 Ctrl+V 粘贴）"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                />
              </svg>
              图片
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
            {!pendingContext && (
              <button
                onClick={handleAttachPage}
                disabled={attaching || isGenerating}
                className="flex items-center gap-1 px-2 py-1 rounded-full text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 transition-colors"
                title="把当前页面的正文作为上下文一起发送"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
                {attaching ? '读取中...' : '附加当前页'}
              </button>
            )}
          </div>
          <button
            onClick={handleSubmit}
            title={isGenerating ? '停止生成' : '发送（Enter）'}
            className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
              isGenerating
                ? 'bg-red-500 hover:bg-red-600 text-white'
                : canSubmit
                ? 'bg-primary-600 hover:bg-primary-700 text-white'
                : 'bg-gray-100 text-gray-400 cursor-not-allowed'
            }`}
            disabled={!isGenerating && !canSubmit}
          >
            {isGenerating ? (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
