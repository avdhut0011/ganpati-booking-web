import RecordTable, { formatMoney, RecordFields } from '../shared/RecordTable';
import { useLanguage } from "../../i18n/LanguageContext";

import React, { useEffect, useState } from 'react';
import { getStats } from '../../api/adminApi';
import LoadingSpinner from '../shared/LoadingSpinner';

const StatsPanel = () => {
  const { tr, t } = useLanguage();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');


  const fetchStats = async (date) => {
    setLoading(true);
    setError('');
    try {
      const data = await getStats(date);
      setStats(data);
    } catch (e) {
      console.error("Stats fetch error:", e);
      setError("डेटा लोड करताना त्रुटी आली.");
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchStats();
  }, []);

  if (loading) return <LoadingSpinner text={tr("ॲनालिटिक्स डेटा लोड होत आहे...")} />;
  if (error || !stats) return <div style={{ color: 'var(--danger)', padding: '20px', fontWeight: 'bold' }}>{tr(error || 'डेटा उपलब्ध नाही')}</div>;

  const totalRevenue = stats.total_received ?? stats.total_revenue ?? 0;
  const cashReceived = stats.total_cash_received ?? stats.cash_received ?? 0;
  const upiReceived = stats.total_upi_received ?? stats.upi_received ?? 0;
  const pendingBalance = stats.total_pending_balance ?? stats.pending_balance ?? 0;
  const totalBusiness = stats.total_business_value ?? (totalRevenue + pendingBalance);

  let ownerList = [];
  if (Array.isArray(stats.owner_stats)) {
    ownerList = stats.owner_stats;
  } else if (stats.owner_stats && typeof stats.owner_stats === 'object') {
    ownerList = Object.keys(stats.owner_stats).map(key => ({
      name: key,
      count: stats.owner_stats[key].count || 0,
      cash: stats.owner_stats[key].cash || 0,
      upi: stats.owner_stats[key].upi || 0,
      bank: stats.owner_stats[key].bank || 0,
      total: stats.owner_stats[key].total ?? ((stats.owner_stats[key].cash || 0) + (stats.owner_stats[key].upi || 0) + (stats.owner_stats[key].bank || 0)),
    }));
  }

  return <div className="record-workspace">
    <section className="card">
      <div className="record-section-head">
        <h2 className="record-section-title">{t('हंगामाचा हिशेब','Season financial summary')}</h2>
        <button type="button" className="btn btn-outline btn-sm" onClick={()=>fetchStats()}>{t('रिफ्रेश','Refresh')}</button>
      </div>
      <div className="record-metrics">
        {[[t('एकूण व्यवसाय','Total business'),totalBusiness],[t('निव्वळ जमा','Net received'),totalRevenue],
          [t('रोख','Cash'),cashReceived],[t('UPI + बँक','UPI + Bank'),upiReceived+(stats.total_bank_received||0)]].map(([label,value])=>
          <div key={label}><small>{label}</small><strong>{formatMoney(value)}</strong></div>)}
      </div>
      <RecordFields fields={[
        [t('एकूण बुकिंग','Total bookings'),stats.total_bookings||0],
        [t('बुकिंग चालू','Open bookings'),stats.booked_count||0],
        [t('पूर्ण जमा','Paid'),stats.paid_count||0],
        [t('रद्द','Cancelled'),stats.cancelled_count||0],
        [t('बाकी','Outstanding'),formatMoney(pendingBalance)],
        [t('एकूण जमा','Gross receipts'),formatMoney(stats.gross)],
        [t('परतावे','Refunds'),formatMoney(stats.refunds)],
        [t('सक्रिय बुकिंगवरील जमा','Received on active bookings'),formatMoney(stats.active_received)],
        [t('रद्द बुकिंगवरील जमा','Retained on cancelled bookings'),formatMoney(stats.retained)],
        [t('UPI','UPI'),formatMoney(stats.total_upi_received)],
        [t('बँक','Bank'),formatMoney(stats.total_bank_received)],
        [t('जुनी जमा','Opening balance'),formatMoney(stats.opening)]
      ]}/>
      {stats.opening>0 && <p className="dw-note">{t('जुन्या जमाची तारीख, पद्धत व कर्मचारी अज्ञात आहेत.','Opening balance has no known date, method or collector.')}</p>}
    </section>
    <section className="card">
      <div className="record-section-head"><h3 className="record-section-title">{t('कर्मचारी संकलन','Employee collections')}</h3></div>
      <RecordTable rows={ownerList} rowKey={row=>row.id??row.name} caption={t('कर्मचारी संकलन','Employee collections')}
        columns={[
          {key:'name',label:t('कर्मचारी','Employee'),className:'record-wrap',sortValue:row=>row.name},
          {key:'count',label:t('बुकिंग','Bookings'),className:'record-number',sortValue:row=>row.count||0,render:row=>row.count||0},
          {key:'cash',label:t('रोख','Cash'),className:'record-number',render:row=>formatMoney(row.cash)},
          {key:'upi',label:'UPI',className:'record-number',render:row=>formatMoney(row.upi)},
          {key:'bank',label:t('बँक','Bank'),className:'record-number',render:row=>formatMoney(row.bank)},
          {key:'total',label:t('निव्वळ जमा','Net received'),className:'record-number',sortValue:row=>row.total||0,render:row=>formatMoney(row.total ?? ((row.cash||0)+(row.upi||0)+(row.bank||0)))}
        ]}/>
    </section>
  </div>;
};

export default StatsPanel;
