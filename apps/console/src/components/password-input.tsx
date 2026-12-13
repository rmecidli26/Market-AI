'use client';
import { useState, type InputHTMLAttributes } from 'react';
import { Icon } from '@/components/icons';

/** Password field with an eye button that shows or hides what is typed. */
export function PasswordInput({
  showLabel = 'Göstər',
  hideLabel = 'Gizlət',
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { showLabel?: string; hideLabel?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="pw-wrap">
      <input {...props} type={shown ? 'text' : 'password'} />
      <button
        type="button"
        className="pw-eye"
        aria-label={shown ? hideLabel : showLabel}
        title={shown ? hideLabel : showLabel}
        aria-pressed={shown}
        onClick={() => setShown((v) => !v)}
        tabIndex={-1}
      >
        <Icon name={shown ? 'eyeOff' : 'eye'} size={18} />
      </button>
    </div>
  );
}
