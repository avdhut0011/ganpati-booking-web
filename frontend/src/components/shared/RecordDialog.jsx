import React, { useEffect, useRef } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';

export default function RecordDialog({ title, subtitle, onClose, children, footer }) {
  const { t } = useLanguage();
  const dialog = useRef(null);
  const headingId = React.useId();
  useEffect(() => {
    const node = dialog.current;
    if (!node.open) node.showModal();
    return () => { if (node.open) node.close(); };
  }, []);
  return <dialog className="record-dialog" ref={dialog} aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === dialog.current) onClose(); }}>
    <div className="record-dialog-shell">
      <header className="record-dialog-header">
        <div><h2 id={headingId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" className="record-close" aria-label={t('बंद करा','Close')} onClick={onClose}>×</button>
      </header>
      <div className="record-dialog-content">{children}</div>
      {footer && <footer className="record-dialog-footer">{footer}</footer>}
    </div>
  </dialog>;
}
