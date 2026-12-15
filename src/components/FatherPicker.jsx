import { useState } from 'react';
import { FATHERS } from '../data/fathers';
import { shortName } from './askFatherChat';
import './FatherPicker.css';

/** A Father's portrait, or his initial when there is none or it fails to load. */
export function FatherAvatar({ father, className = '' }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`father-avatar ${className}`} aria-hidden="true">
      {father.image && !failed
        ? <img src={father.image} alt="" loading="lazy" onError={() => setFailed(true)} />
        : shortName(father).charAt(0)}
    </span>
  );
}

/**
 * Choose one Father to ask, or all of them. `compact` shows portraits only,
 * for the sidebar; otherwise each portrait carries his name and dates.
 */
export default function FatherPicker({ value, onChange, labelledBy, compact = false }) {
  return (
    <div
      className={`father-picker${compact ? ' father-picker--compact' : ''}`}
      role="group"
      aria-labelledby={labelledBy}
    >
      {compact && (
        <button
          type="button"
          className="father-picker__option father-picker__option--all"
          aria-pressed={!value}
          aria-label="All the Fathers"
          title="All the Fathers"
          onClick={() => onChange('')}
        >
          <span className="father-avatar" aria-hidden="true">All</span>
        </button>
      )}
      {FATHERS.map(f => (
        <button
          key={f.id}
          type="button"
          className="father-picker__option"
          aria-pressed={value === f.id}
          aria-label={compact ? shortName(f) : undefined}
          title={compact ? shortName(f) : undefined}
          onClick={() => onChange(value === f.id ? '' : f.id)}
        >
          <FatherAvatar father={f} />
          {!compact && <span className="father-picker__name">{shortName(f)}</span>}
          {!compact && <span className="father-picker__dates">{f.dates.replace(/ AD$/, '')}</span>}
        </button>
      ))}
    </div>
  );
}
