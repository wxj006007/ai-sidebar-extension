import { ArrowUpRight, FileText, Languages, Lightbulb, LoaderCircle, PenLine } from 'lucide-react';
import { useChat } from '../context/ChatContext';
import { tools, type Tool } from '../context/compose';

export const toolIcons = { summary: FileText, translate: Languages, polish: PenLine, ideas: Lightbulb };

export default function QuickTools({ onSelect }: { onSelect?: () => void }) {
  const { readPage, reading, updateDraft, state, draft } = useChat();
  function select(tool: Tool) {
    onSelect?.();
    if (tool === 'summary') void readPage(true);
    else updateDraft({ tool, option: undefined });
  }
  return (
    <div className={onSelect ? 'tool-list' : 'tool-grid'}>
      {(Object.keys(tools) as Tool[]).map(tool => {
        const Icon = tool === 'summary' && reading ? LoaderCircle : toolIcons[tool];
        return (
          <button key={tool} className={'tool ' + tool} onClick={() => select(tool)}
            disabled={tool === 'summary' && (!!state.reply || reading)} aria-pressed={draft.tool === tool}>
            <span className="tool-icon"><Icon size={19} /></span>
            {tool === 'summary' && reading ? '读取中…' : tools[tool].name}
            {!onSelect && <ArrowUpRight size={15} className="tool-arrow" />}
          </button>
        );
      })}
    </div>
  );
}
