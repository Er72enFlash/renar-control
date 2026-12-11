import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, CircleAlert, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n';

export type Tone = 'ok' | 'warn' | 'bad' | 'idle';

/** Colour always comes with a word. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`status ${tone}`}>{children}</span>;
}

export function Panel({
  title,
  sub,
  actions,
  flush,
  children,
  id,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  flush?: boolean;
  children: ReactNode;
  id?: string;
}) {
  const headingId = id ? `${id}-h` : undefined;
  return (
    <section id={id} className={`panel${flush ? ' panel-flush' : ''}`} aria-labelledby={headingId}>
      {(title || actions) && (
        <header className="panel-head">
          {title && <h2 id={headingId}>{title}</h2>}
          {sub && <span className="sub">{sub}</span>}
          {actions && <div className="end">{actions}</div>}
        </header>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function Empty({ title, body, actions }: { title: string; body?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="banner bad" role="alert">
      <CircleAlert aria-hidden />
      <div className="grow">{t('c.error_load', { msg: (error as Error)?.message ?? '' })}</div>
      {onRetry && (
        <button className="btn btn-sm" onClick={onRetry}>
          <RefreshCw aria-hidden /> {t('c.retry')}
        </button>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div aria-busy="true" aria-live="polite" style={{ padding: 14, display: 'grid', gap: 14 }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: `2fr repeat(${cols - 1}, 1fr)`, gap: 16 }}>
          {Array.from({ length: cols }, (_, j) => (
            <span key={j} className="sk" style={{ width: `${60 + ((i * 7 + j * 13) % 35)}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    />
  );
}

/** Lead stage glyph from the Renar mark: square (waiting) → line (moving) → circle (done). */
export function StageGlyph({ step }: { step: 0 | 1 | 2 | 3 }) {
  return (
    <svg className="glyph" viewBox="0 0 28 14" aria-hidden width="28" height="14">
      <rect x="1" y="3" width="8" height="8" rx="2" fill={step >= 1 ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" />
      <path d="M9 7h6" stroke="currentColor" strokeWidth="1.5" opacity={step >= 2 ? 1 : 0.35} />
      <circle cx="20" cy="7" r="4" fill={step >= 3 ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" opacity={step >= 2 ? 1 : 0.35} />
    </svg>
  );
}

// ---------- toasts ----------

interface Toast { id: number; tone: 'ok' | 'bad'; text: string }
const ToastCtx = createContext<(tone: 'ok' | 'bad', text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = useCallback((tone: 'ok' | 'bad', text: string) => {
    const id = ++seq.current;
    setItems((xs) => [...xs.slice(-2), { id, tone, text }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), tone === 'bad' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((x) => (
          <div key={x.id} className={`toast ${x.tone}`}>
            {x.tone === 'ok' ? <CheckCircle2 aria-hidden /> : <AlertTriangle aria-hidden />}
            <span>{x.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ---------- confirm dialog (native <dialog>, focus trapped by the browser) ----------

export function Confirm({
  open,
  title,
  body,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} aria-labelledby="confirm-title">
      <div className="dlg">
        <div className="dlg-body">
          <h2 id="confirm-title">{title}</h2>
          <p>{body}</p>
        </div>
        <div className="dlg-foot">
          <button className="btn" onClick={onClose} autoFocus>
            {t('c.cancel')}
          </button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} aria-busy={busy}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** A native modal dialog shell; content supplies .dlg-body / .dlg-foot. */
export function Modal({ open, onClose, labelId, wide, children }: { open: boolean; onClose: () => void; labelId: string; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} aria-labelledby={labelId}>
      <div className={`dlg${wide ? ' wide' : ''}`}>{open && children}</div>
    </dialog>
  );
}
