import { effortChoices, effortLabel } from '../../shared/reasoning';
import type { SavedModel } from '../../shared/types';

export default function EffortSelect({ model, disabled, onChange }: {
  model: SavedModel;
  disabled?: boolean;
  onChange: (effort: string) => void;
}) {
  const levels = effortChoices(model);
  return (
    <label className="effort-select">
      思考强度
      <select aria-label="思考强度" value={model.reasoningEffort ?? ''} disabled={disabled || !levels.length}
        onChange={event => onChange(event.target.value)}>
        <option value="">服务端默认</option>
        {levels.map(level => {
          const label = effortLabel(level);
          return <option key={level} value={level}>{label === level ? level : label + ' · ' + level}</option>;
        })}
      </select>
    </label>
  );
}
