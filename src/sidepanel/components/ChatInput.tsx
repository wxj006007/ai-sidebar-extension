import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, FileText, Globe2, ImagePlus, LoaderCircle, Square, WandSparkles, X } from 'lucide-react';
import { MAX_IMAGES_PER_MESSAGE } from '../../shared/constants';
import { blobToCompressedDataUrl } from '../../shared/image-utils';
import { useChat } from '../context/ChatContext';
import { contextLabel } from '../../shared/context-format';
import { canSend, pageImages, tools } from '../context/compose';
import ModelSwitcher, { Popover } from './ModelSwitcher';
import QuickTools, { toolIcons } from './QuickTools';
import '../styles/composer.css';

function Attachments() {
  const { draft, updateDraft } = useChat();
  const { contexts, images, tool } = draft;
  const attachedImages = pageImages(draft);
  function detach(index: number) {
    updateDraft({
      contexts: contexts.filter((_, i) => i !== index),
      tool: tool === 'summary' && contexts[index].attachFullPage ? undefined : tool,
    });
  }
  function removeImage(index: number) {
    for (const [i, page] of contexts.entries()) {
      const pictures = page.images ?? [];
      if (index < pictures.length) {
        const remaining = pictures.filter((_, j) => j !== index);
        if (!remaining.length && !page.selection && !page.attachFullPage) return detach(i);
        return updateDraft({ contexts: contexts.map((item, j) => j === i ? { ...page, images: remaining } : item) });
      }
      index -= pictures.length;
    }
    updateDraft({ images: images.filter((_, i) => i !== index) });
  }
  return <>
    {contexts.map((context, index) => (
      <div className="context-chip" key={index}>
        <FileText size={17} />
        <div>
          <strong title={context.url}>{contextLabel(context, index)} · {context.title || context.url}</strong>
          {context.selection && <p title={context.selection}>{context.selection}</p>}
        </div>
        <button className="icon-button" title={'移除' + contextLabel(context, index)} onClick={() => detach(index)}><X size={15} /></button>
      </div>
    ))}
    {!!(attachedImages.length + images.length) && <div className="image-strip">
      {[...attachedImages, ...images].map((url, i) => <div key={i}>
        <img src={url} alt={'待发送图片 ' + (i + 1)} />
        <button aria-label={'移除图片 ' + (i + 1)} onClick={() => removeImage(i)}><X size={12} /></button>
      </div>)}
    </div>}
  </>;
}

function ToolChip() {
  const { draft, updateDraft } = useChat();
  if (!draft.tool) return null;
  const Icon = toolIcons[draft.tool];
  const { name, options } = tools[draft.tool];
  return <div className="tool-chip">
    <Icon size={15} />{name}
    {!!options.length && <label>
      <select aria-label={name + '选项'} value={draft.option ?? options[0]} onChange={event => updateDraft({ option: event.target.value })}>
        {options.map(option => <option key={option}>{option}</option>)}
      </select>
      <ChevronDown size={13} />
    </label>}
    <button className="icon-button" title="退出工具" onClick={() => updateDraft({ tool: undefined, option: undefined })}><X size={14} /></button>
  </div>;
}

export default function ChatInput({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { draft, updateDraft, notify, sendMessage, stopGeneration, isConfigured, readPage, reading, state, dispatch } = useChat();
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const { tool, text, contexts, images } = draft;
  const generating = !!state.reply;
  const elsewhere = state.generatingConversationId && state.generatingConversationId !== state.currentConversationId;
  const ready = canSend(draft) && !processing && !reading;

  useLayoutEffect(() => {
    const el = input.current!;
    el.style.height = '0px';
    el.style.height = el.scrollHeight + 'px';
  }, [text]);
  useEffect(() => {
    if (contexts.length || tool) input.current?.focus();
  }, [contexts, tool]);

  async function addFiles(files: FileList) {
    const candidates = Array.from(files).filter(f => f.type.startsWith('image/'));
    if (!candidates.length) return notify('请选择图片文件');
    const available = MAX_IMAGES_PER_MESSAGE - images.length - pageImages(draft).length;
    if (candidates.length > available) notify('每条消息最多附加 ' + MAX_IMAGES_PER_MESSAGE + ' 张图片');
    if (processing || available <= 0) return;
    setProcessing(true);
    const accepted = candidates.slice(0, available);
    const results = await Promise.all(accepted.map(blobToCompressedDataUrl));
    const valid = results.filter((url): url is string => !!url);
    if (valid.length < accepted.length) notify('部分图片无法读取，请使用 20 MB 内的常见图片格式');
    if (valid.length) updateDraft({ images: images.concat(valid) });
    setProcessing(false);
    input.current?.focus();
  }

  function submit() {
    if (generating || !ready) return;
    if (!isConfigured) return onOpenSettings();
    sendMessage();
    input.current?.focus();
  }

  return (
    <footer className="composer-wrap">
      {elsewhere && <button className="return-to-active" onClick={() => dispatch({
        type: 'SWITCH_CONVERSATION', conversationId: state.generatingConversationId!,
      })}>正在另一段对话中回复 · 返回查看</button>}
      <div className={'composer' + (dragging ? ' dragging' : '')}
        onDragOver={event => {
          if (event.dataTransfer.types.includes('Files')) {
            event.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
        onDrop={event => {
          setDragging(false);
          if (event.dataTransfer.files.length) {
            event.preventDefault();
            void addFiles(event.dataTransfer.files);
          }
        }}>
        <div className="composer-body">
          <ToolChip />
          <Attachments />
          <textarea ref={input} rows={1} aria-label="消息" value={text}
            placeholder={tool ? tools[tool].placeholder : contexts.length ? '想了解这些内容的哪些方面？' : '输入消息，或粘贴图片…'}
            onChange={event => updateDraft({ text: event.target.value })}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229 || event.shiftKey) return;
              event.preventDefault();
              submit();
            }}
            onPaste={event => {
              if (!event.clipboardData.files.length) return;
              event.preventDefault();
              const pasted = event.clipboardData.getData('text/plain');
              const { selectionStart, selectionEnd } = event.currentTarget;
              if (pasted) updateDraft({ text: text.slice(0, selectionStart) + pasted + text.slice(selectionEnd) });
              void addFiles(event.clipboardData.files);
            }} />
        </div>
        <div className="composer-row">
          <ModelSwitcher onOpenSettings={onOpenSettings} />
          <span className="composer-spacer" />
          <Popover label="快捷工具" button={<WandSparkles size={18} />}>
            {close => <QuickTools onSelect={close} />}
          </Popover>
          <button className="icon-button" title="添加图片" disabled={processing} onClick={() => picker.current?.click()}>
            {processing ? <LoaderCircle size={18} /> : <ImagePlus size={18} />}
          </button>
          <input type="file" ref={picker} accept="image/*" multiple hidden onChange={event => {
            if (event.target.files?.length) void addFiles(event.target.files);
            event.target.value = '';
          }} />
          <button className="icon-button" title="附加当前页" aria-pressed={contexts.some(page => page.attachFullPage)} disabled={reading}
            onClick={() => readPage()}>{reading ? <LoaderCircle size={18} /> : <Globe2 size={18} />}</button>
          {generating
            ? <button className="send-button stop" disabled={state.stopping} onClick={stopGeneration} title={elsewhere ? '停止另一对话的生成' : '停止生成'}>
              <Square size={13} fill="currentColor" />
            </button>
            : <button className="send-button" disabled={!ready} onClick={submit} title="发送 (Enter)" aria-label="发送">
              <ArrowUp size={21} strokeWidth={2.25} />
            </button>}
        </div>
      </div>
    </footer>
  );
}
