import { useLanguage } from "../../i18n/LanguageContext";
import React from 'react';
import RecordTable, { formatMoney } from '../shared/RecordTable';

const money = value => value.toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

function download(day) {
  const cell = value => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const rows = [
    ['ID', 'Booking', 'Date and time (IST)', 'Type', 'Amount (INR)', 'Mode', 'Collector ID', 'Collector', 'Recorded by ID', 'Reason'],
    ...day.transactions.map(t => [t.id, t.bookingId, t.timestamp, t.kind, t.amountPaise / 100,
      t.mode, t.collectorId, t.collector, t.recordedBy, t.reason])
  ];
  const csv = rows.map(row => row.map(cell).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  link.download = `collections-${day.date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function DailyClosing({ daily, onDay, counted, setCounted, locked }) {
  const { tr, t } = useLanguage();

  const variance = (Math.round(Number(counted) * 100) - Math.round(daily.cash * 100)) / 100;
  return <section className="card" style={{ marginBottom: 18 }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
      <h3>{tr("दैनिक हिशेब · IST")}</h3>
      <input aria-label={tr("हिशेबाची तारीख")} type="date" value={daily.date} onChange={e => onDay(e.target.value)} />
      <button className="btn btn-primary" onClick={() => download(daily)}>{tr("व्यवहार CSV")}</button>
    </div>
    <div className="record-metrics">
      {[[t('एकूण जमा','Gross receipts'),daily.gross],[t('परतावे','Refunds'),daily.refunds],
        [t('निव्वळ जमा','Net received'),daily.total],[t('रोख','Net cash'),daily.cash]].map(([label,value])=>
        <div key={label}><small>{label}</small><strong>{formatMoney(value)}</strong></div>)}
    </div>
    <RecordTable caption={t('कर्मचारी हिशेब','Employee collections')} pageSize={0}
      rows={[...daily.owners, {...daily,name:'एकूण'}]} rowKey={(row)=>row.id ?? row.name}
      columns={[
        {key:'employee',label:t('कर्मचारी','Employee'),render:row=>row.id==null&&row.name==='एकूण'?tr(row.name):row.name},
        ...[['cash',t('रोख','Cash')],['upi','UPI'],['bank',t('बँक','Bank')],['refunds',t('परतावे','Refunds')],['total',t('निव्वळ','Net')]]
          .map(([key,label])=>({key,label,className:'record-number',render:row=>money(row[key])}))
      ]}/>
    <p>{tr("पद्धतीनुसार रक्कम परतावे वजा करून दाखवली आहे.")}</p>
    <label>{tr("प्रत्यक्ष निव्वळ रोख (सुरुवातीची शिल्लक वगळून)")}<input disabled={locked} type="number" step="0.01" placeholder="₹" value={counted} onChange={e => setCounted(e.target.value)}
        style={{ margin: 8, padding: 8, width: 130 }} />
    </label>
    {counted !== '' && <strong role="status" style={{ color: variance ? 'var(--danger)' : 'var(--success)' }}>
      {tr(variance ? `फरक ${money(variance)}` : 'हिशेब जुळला')}
    </strong>}
    <details style={{ marginTop: 12, overflowX: 'auto' }}>
      <summary style={{ cursor: 'pointer' }}>{tr("दिवसाचे व्यवहार (")}{daily.transactions.length})</summary>
      <RecordTable caption={t('दिवसाचे व्यवहार','Daily transactions')} pageSize={15} rows={daily.transactions} rowKey={row=>row.id}
        columns={[
          {key:'timestamp',label:t('वेळ · IST','Time · IST'),render:row=>row.timestamp?.slice(11,19)||'—'},
          {key:'bookingId',label:t('बुकिंग क्र.','Booking no.')},
          {key:'kind',label:t('व्यवहार','Transaction'),render:row=>tr(row.kind)},
          {key:'collector',label:t('कर्मचारी','Employee')},
          {key:'mode',label:t('पद्धत','Method'),render:row=>tr(row.mode)},
          {key:'amount',label:t('रक्कम','Amount'),className:'record-number',render:row=>money(row.amountPaise/100)},
          {key:'reason',label:t('कारण','Reason'),className:'record-wrap'}
        ]}/>
    </details>
  </section>;
}
