type ToggleProps = {
  checked: boolean;
  onChange: () => void;
  label?: string;
  title?: string;
  className?: string;
};

export function Toggle({ checked, onChange, label, title, className = '' }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title ?? label}
      onClick={onChange}
      className={`relative !h-6 !min-h-0 !w-11 !shrink-0 !rounded-full !border-0 !p-0 transition-colors ${checked ? '!bg-slate-300' : '!bg-white/15'} ${className}`}
    >
      <span className={`absolute top-1 size-4 rounded-full shadow-sm transition-transform ${checked ? 'translate-x-2 bg-black/80' : 'bg-white -translate-x-2'}`} />
    </button>
  );
}
