import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isHex } from '../core/images';
import { Icon } from './icons';

/** Shared controls for every studio page. */

export function IconButton({
  icon,
  tip,
  onClick,
  active,
  disabled,
  danger,
  shortcut,
}: {
  icon: string;
  tip: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      className={`ibtn ${active ? 'on' : ''} ${danger ? 'danger' : ''}`}
      onClick={onClick}
      disabled={disabled}
      data-tip={shortcut ? `${tip} (${shortcut})` : tip}
      aria-label={tip}
      aria-pressed={active}
    >
      <Icon name={icon} />
    </button>
  );
}

export function Button({
  children,
  onClick,
  kind = 'normal',
  disabled,
  icon,
  tip,
}: {
  children: ReactNode;
  onClick: () => void;
  kind?: 'normal' | 'primary' | 'danger' | 'quiet';
  disabled?: boolean;
  icon?: string;
  tip?: string;
}) {
  return (
    <button type="button" className={`btn ${kind}`} onClick={onClick} disabled={disabled} data-tip={tip}>
      {icon && <Icon name={icon} />}
      <span>{children}</span>
    </button>
  );
}

/** Collapsible property group in the right sidebar. */
export function Section({ title, children, actions, open: initial = true }: { title: string; children: ReactNode; actions?: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className={`sec ${open ? 'open' : ''}`}>
      <header className="sec-head">
        <button type="button" className="sec-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name={open ? 'down' : 'right'} size={12} />
          {title}
        </button>
        {actions && <div className="sec-actions">{actions}</div>}
      </header>
      {open && <div className="sec-body">{children}</div>}
    </section>
  );
}

export function Field({ label, children, tip, wide }: { label: string; children: ReactNode; tip?: string; wide?: boolean }) {
  return (
    <label className={`field ${wide ? 'wide' : ''}`} data-tip={tip}>
      <span className="field-label">{label}</span>
      <span className="field-ctrl">{children}</span>
    </label>
  );
}

export function TextInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <input className="inp" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function NumberInput({
  value,
  onChange,
  min = -9999,
  max = 9999,
  step = 1,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (s: string) => {
    const n = Number(s);
    if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
    else setText(String(value));
  };
  return (
    <input
      className="inp num"
      type="number"
      value={text}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value !== '' && Number.isFinite(Number(e.target.value))) commit(e.target.value);
      }}
      onBlur={(e) => commit(e.target.value)}
    />
  );
}

export function Slider({ value, onChange, min, max, step = 1 }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  return (
    <span className="slider">
      <input type="range" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{value > 0 && min < 0 ? `+${value}` : value}</output>
    </span>
  );
}

export function Select<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <select className="inp" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={value} className={`toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)}>
      <span className="toggle-knob" />
      {label && <span className="toggle-label">{label}</span>}
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; tip?: string }[] }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)} data-tip={o.tip}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Swatch + hex text + native picker. `onReset` shows a reset control for optional colours. */
export function ColorInput({ value, onChange, onReset, placeholder }: { value: string | undefined; onChange: (v: string) => void; onReset?: () => void; placeholder?: string }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  return (
    <span className="color">
      <label className={`swatch ${value ? '' : 'unset'}`} style={{ background: value ?? placeholder }} data-tip="Pick a colour">
        <input type="color" value={value ?? placeholder ?? '#000000'} onChange={(e) => onChange(e.target.value)} />
      </label>
      <input
        className="inp hex"
        value={text}
        placeholder={placeholder ?? 'none'}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          if (isHex(e.target.value)) onChange(e.target.value.toLowerCase());
        }}
        onBlur={() => setText(value ?? '')}
      />
      {onReset && value && (
        <button type="button" className="ibtn tiny" onClick={onReset} data-tip="Use the inherited colour" aria-label="Reset colour">
          <Icon name="close" size={12} />
        </button>
      )}
    </span>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children && <div className="empty-text">{children}</div>}
      {action}
    </div>
  );
}

/** A list of selectable rows with an action bar (templates, uniforms, hairstyles...). */
export function ItemList<T extends { id: string }>({
  items,
  selected,
  onSelect,
  render,
  onAdd,
  onDuplicate,
  onDelete,
  addLabel = 'New',
}: {
  items: T[];
  selected: string | null;
  onSelect: (id: string) => void;
  render: (item: T) => ReactNode;
  onAdd?: () => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
  addLabel?: string;
}) {
  return (
    <div className="ilist">
      <div className="ilist-rows" role="listbox">
        {items.map((it) => (
          <button key={it.id} type="button" role="option" aria-selected={it.id === selected} className={`ilist-row ${it.id === selected ? 'sel' : ''}`} onClick={() => onSelect(it.id)}>
            {render(it)}
          </button>
        ))}
      </div>
      <div className="ilist-bar">
        {onAdd && (
          <Button icon="plus" onClick={onAdd} kind="quiet">
            {addLabel}
          </Button>
        )}
        <span className="grow" />
        {onDuplicate && <IconButton icon="copy" tip="Duplicate" disabled={!selected} onClick={() => selected && onDuplicate(selected)} />}
        {onDelete && <IconButton icon="trash" tip="Delete" danger disabled={!selected} onClick={() => selected && onDelete(selected)} />}
      </div>
    </div>
  );
}

/* ---------- confirm dialog (promise based) ---------- */

interface ConfirmReq {
  title: string;
  body: ReactNode;
  confirm: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}
let pushConfirm: ((r: ConfirmReq) => void) | null = null;

export function confirmDialog(title: string, body: ReactNode, confirm = 'Continue', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    if (!pushConfirm) return resolve(window.confirm(title));
    pushConfirm({ title, body, confirm, danger, resolve });
  });
}

export function ConfirmHost() {
  const [req, setReq] = useState<ConfirmReq | null>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    pushConfirm = setReq;
    return () => {
      pushConfirm = null;
    };
  }, []);
  useEffect(() => okRef.current?.focus(), [req]);
  if (!req) return null;
  const done = (ok: boolean) => {
    req.resolve(ok);
    setReq(null);
  };
  return (
    <div className="modal-back" onMouseDown={() => done(false)} onKeyDown={(e) => e.key === 'Escape' && done(false)}>
      <div className="modal" role="dialog" aria-modal aria-labelledby="dlg-title" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="dlg-title">{req.title}</h2>
        <div className="modal-body">{req.body}</div>
        <div className="modal-bar">
          <Button kind="quiet" onClick={() => done(false)}>
            Cancel
          </Button>
          <button ref={okRef} type="button" className={`btn ${req.danger ? 'danger' : 'primary'}`} onClick={() => done(true)}>
            <span>{req.confirm}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** Hidden file input triggered by a button. */
export function FilePick({ accept, multiple, onFiles, children, icon = 'import', tip }: { accept: string; multiple?: boolean; onFiles: (f: File[]) => void; children: ReactNode; icon?: string; tip?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button icon={icon} onClick={() => ref.current?.click()} tip={tip}>
        {children}
      </Button>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}
