import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import './records.css';

export const formatMoney = value => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2
}).format(Number(value) || 0);

export function StatusBadge({ status, label }) {
  const { tr } = useLanguage();
  const code = String(status || '').toUpperCase();
  const tone = ['PAID', 'AVAILABLE', 'COMPLETED', 'DELIVERED', 'ACTIVE'].includes(code) ? 'positive'
    : ['CANCELLED', 'BLOCKED', 'DISABLED', 'DECLINED'].includes(code) ? 'negative'
    : 'pending';
  const display = { PAID: 'Paid', BOOKED: 'Booked', CANCELLED: 'Cancelled', PENDING: 'Pending',
    AVAILABLE: 'Available', RESERVED: 'Reserved', COMPLETED: 'Completed', DELIVERED: 'Delivered',
    BLOCKED: 'Blocked', READY: 'Ready', DISPATCHED: 'Dispatched', ACTIVE: 'Active', DISABLED: 'Disabled' };
  return <span className={'record-status ' + tone}>{label || tr(display[code] || code) || '—'}</span>;
}

export default function RecordTable({ columns, rows, rowKey, pageSize = 20, empty, caption, className = '' }) {
  const { t } = useLanguage();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState(null);
  const scroll = useRef(null);
  const [overflowing, setOverflowing] = useState(false);
  const ordered = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find(item => item.key === sort.key);
    if (!column?.sortValue) return rows;
    return [...rows].sort((left, right) => {
      const a = column.sortValue(left);
      const b = column.sortValue(right);
      const result = typeof a === 'number' && typeof b === 'number'
        ? a - b : String(a ?? '').localeCompare(String(b ?? ''), 'en-IN', { numeric: true });
      return sort.direction === 'asc' ? result : -result;
    });
  }, [rows, columns, sort]);
  const totalPages = pageSize ? Math.max(1, Math.ceil(ordered.length / pageSize)) : 1;
  const current = Math.min(page, totalPages);
  const first = pageSize ? (current - 1) * pageSize : 0;
  const shown = pageSize ? ordered.slice(first, first + pageSize) : ordered;
  useEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const update = () => setOverflowing(element.scrollWidth > element.clientWidth + 2);
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize',update);
      return () => window.removeEventListener('resize',update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [shown.length, columns.length]);
  function toggleSort(column) {
    setSort(previous => ({ key: column.key, direction: previous?.key === column.key && previous.direction === 'asc' ? 'desc' : 'asc' }));
    setPage(1);
  }
  return <div className={'record-table-panel ' + className}>
    {overflowing && <div className="record-table-hint">{t('सर्व स्तंभ पाहण्यासाठी बाजूला सरकवा','Swipe sideways to see all columns')} ↔</div>}
    <div className="record-scroll" ref={scroll} tabIndex={0} aria-label={caption || t('नोंदी', 'Records')}>
      <table className="record-table">
        {caption && <caption className="record-sr-only">{caption}</caption>}
        <thead><tr>{columns.map(column => <th key={column.key} scope="col" className={column.className || ''}
          aria-sort={column.sortValue ? (sort?.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}>
          {column.sortValue ? <button type="button" className="record-sort" onClick={() => toggleSort(column)}>
            {column.label}<span aria-hidden="true">{sort?.key === column.key ? (sort.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
          </button> : column.label}
        </th>)}</tr></thead>
        <tbody>{shown.length ? shown.map(row => <tr key={rowKey(row)}>
          {columns.map(column => <td className={column.className || ''} key={column.key}>
            {column.render ? column.render(row) : row[column.key] ?? '—'}
          </td>)}
        </tr>) : <tr><td className="record-empty" colSpan={columns.length}>
          <i className="fa-regular fa-folder-open" aria-hidden="true"/><span>{empty || t('नोंदी सापडल्या नाहीत.', 'No records found.')}</span>
        </td></tr>}</tbody>
      </table>
    </div>
    {!!pageSize && <footer className="record-pagination">
      <span>{ordered.length ? first + 1 : 0}–{first + shown.length} / {ordered.length} {t('नोंदी','records')}</span>
      {totalPages > 1 && <div>
        <button type="button" className="btn btn-outline btn-sm" disabled={current === 1} onClick={() => setPage(current - 1)}>{t('मागील','Previous')}</button>
        <span>{current} / {totalPages}</span>
        <button type="button" className="btn btn-outline btn-sm" disabled={current === totalPages} onClick={() => setPage(current + 1)}>{t('पुढील','Next')}</button>
      </div>}
    </footer>}
  </div>;
}

export function RecordFields({ fields }) {
  return <dl className="record-fields">
    {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
  </dl>;
}
