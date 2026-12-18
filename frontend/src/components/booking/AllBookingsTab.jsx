import { useLanguage } from "../../i18n/LanguageContext";
import { useAuth } from '../../context/AuthContext';
import BookingRecords from './BookingRecords';
import RecordTable, { formatMoney } from '../shared/RecordTable';
import React, { useState, useMemo } from 'react';

const AllBookingsTab = ({ bookings = [], onRefresh, ownersList = [], activeStall }) => {
  const { t } = useLanguage();
  const [search, setSearch] = useState('');
  const [searchType, setSearchType] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const safeList = Array.isArray(bookings) ? bookings : [];

  const filteredBookings = useMemo(() => {
    let startObj = startDate ? new Date(startDate) : null;
    let endObj = endDate ? new Date(endDate) : null;
    if (startObj) startObj.setHours(0, 0, 0, 0);
    if (endObj) endObj.setHours(23, 59, 59, 999);

    return safeList.filter(b => {
      if (!b) return false;

      // 1. Query & Search Type Filter
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const name = (b.customerName || '').toLowerCase();
        const mob = (b.mobileNumber || '').toLowerCase();
        const id = (b.bookingId || '').toLowerCase();
        const statue = (b.statueNumber || '').toLowerCase();

        if (searchType === 'NAME' && !name.includes(q)) return false;
        if (searchType === 'MOBILE' && !mob.includes(q)) return false;
        if (searchType === 'ID' && !id.includes(q)) return false;
        if (searchType === 'STATUE' && !statue.includes(q)) return false;
        if (searchType === 'ALL' && !name.includes(q) && !mob.includes(q) && !id.includes(q) && !statue.includes(q)) return false;
      }

      // 2. Owner Filter
      if (ownerFilter !== 'ALL' && (b.bookedByOwner || '') !== ownerFilter) return false;

      // 3. Status Filter
      if (statusFilter !== 'ALL' && (b.bookingStatus || '') !== statusFilter) return false;

      // 4. Date Filter
      if (startObj || endObj) {
        let bDate = null;
        if (b.bookingDate && b.bookingDate.includes('/')) {
          const parts = b.bookingDate.split('/');
          if (parts.length === 3) bDate = new Date(parts[2], parts[1] - 1, parts[0]);
        } else if (b.bookingDate) {
          bDate = new Date(b.bookingDate);
        }

        if (bDate) {
          if (startObj && bDate < startObj) return false;
          if (endObj && bDate > endObj) return false;
        }
      }

      return true;
    });
  }, [safeList, search, searchType, startDate, endDate, ownerFilter, statusFilter]);

  const {adminUser} = useAuth();
  const stats = useMemo(() => {
    let totalBusiness = 0;
    let totalCash = 0;
    let totalUpi = 0;
    let totalPending = 0;
    let paidCount = 0;
    let bookedCount = 0;
    let cancelledCount = 0;
    const ownerMap = Object.create(null);
    let opening = 0;

    function getOwner(name) {
      const clean = name ? String(name).trim() : 'इतर';
      if (!ownerMap[clean]) {
        ownerMap[clean] = { name: clean, bookingsCount: 0, cashCollected: 0, upiCollected: 0 };
      }
      return ownerMap[clean];
    }

    filteredBookings.forEach(b => {
      const status = (b.bookingStatus || '').toUpperCase();
      const totalAmt = parseFloat(b.totalAmount) || 0;
      const balAmt = parseFloat(b.balanceAmount) || 0;
      if (status === 'CANCELLED') {
        cancelledCount++;
      } else {
        totalBusiness += totalAmt;
        if (status === 'PAID') {
          paidCount++;
        } else {
          bookedCount++;
          totalPending += balAmt;
        }
      }

      getOwner(b.bookedByOwner).bookingsCount++;
      for (const row of b.transactions || []) {
        if (row.kind === 'OPENING') {
          opening += row.amountPaise;
          continue;
        }
        const collector = getOwner(row.collector);
        if (row.mode === 'CASH') {
          totalCash += row.amountPaise;
          collector.cashCollected += row.amountPaise;
        } else {
          totalUpi += row.amountPaise;
          collector.upiCollected += row.amountPaise;
        }
      }
    });

    for (const item of Object.values(ownerMap)) {
      item.cashCollected /= 100;
      item.upiCollected /= 100;
    }
    const totalReceived = (totalCash + totalUpi + opening) / 100;
    totalCash /= 100;
    totalUpi /= 100;
    const cashPct = totalReceived > 0 ? Math.round((totalCash / totalReceived) * 100) : 0;
    const upiPct = totalReceived > 0 ? Math.round((totalUpi / totalReceived) * 100) : 0;

    return {
      totalBusiness,
      totalReceived, opening: opening / 100,
      totalCash,
      totalUpi,
      totalPending,
      cashPct,
      upiPct,
      paidCount,
      bookedCount,
      cancelledCount,
      ownerMap
    };
  }, [filteredBookings]);

  const resetFilters = () => {
    setSearch('');
    setSearchType('ALL');
    setStartDate('');
    setEndDate('');
    setOwnerFilter('ALL');
    setStatusFilter('ALL');
  };

  const ownerOptions = [...new Set([...ownersList, ...safeList.map(row=>row.bookedByOwner)].filter(Boolean))];
  const statusOptions = [
    ['ALL', t('सर्व बुकिंग','All bookings')],
    ['BOOKED', t('बाकी असलेले','Outstanding')],
    ['PAID', t('पूर्ण जमा','Paid')],
    ['CANCELLED', t('रद्द','Cancelled')]
  ];
  const ownerColumns = [
    {key:'name',label:t('कर्मचारी','Employee'),className:'record-wrap',sortValue:row=>row.name},
    {key:'bookingsCount',label:t('बुकिंग','Bookings'),className:'record-number',sortValue:row=>row.bookingsCount},
    {key:'cashCollected',label:t('रोख','Cash'),className:'record-number',render:row=>formatMoney(row.cashCollected)},
    {key:'upiCollected',label:t('UPI / बँक','UPI / Bank'),className:'record-number',render:row=>formatMoney(row.upiCollected)},
    {key:'total',label:t('एकूण जमा','Net collection'),className:'record-number',render:row=>formatMoney(row.cashCollected+row.upiCollected)}
  ];
  return <div className="record-workspace">
    <section className="card">
      <div className="record-section-head">
        <h2 className="record-section-title">{t('बुकिंग नोंदवही','Booking register')}</h2>
        <div className="record-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={resetFilters}>{t('रीसेट','Reset')}</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={onRefresh}><i className="fa-solid fa-arrows-rotate" aria-hidden="true"/> {t('रिफ्रेश','Refresh')}</button>
        </div>
      </div>
      <div className="record-filter-bar">
        {statusOptions.map(([status,label])=><button type="button" key={status} aria-pressed={statusFilter===status} onClick={()=>setStatusFilter(status)}>
          {label}<span className="record-count">{status==='ALL'?safeList.length:safeList.filter(row=>row.bookingStatus===status).length}</span>
        </button>)}
      </div>
      <div className="record-toolbar">
        <input type="search" className="form-control" aria-label={t('बुकिंग शोधा','Search bookings')}
          placeholder={t('नाव, मोबाईल, बुकिंग क्र. किंवा मूर्ती','Name, mobile, booking no. or idol')}
          value={search} onChange={event=>setSearch(event.target.value)}/>
      </div>
      <details className="record-advanced">
        <summary>{t('अधिक फिल्टर','More filters')}{(searchType!=='ALL'||startDate||endDate||ownerFilter!=='ALL') && ' •'}</summary>
        <div className="record-form-grid">
          <label>{t('शोध फील्ड','Search field')}
            <select className="form-control" value={searchType} onChange={event=>setSearchType(event.target.value)}>
              {[['ALL','सर्व','All'],['NAME','नाव','Name'],['MOBILE','मोबाईल','Mobile'],['ID','बुकिंग क्र.','Booking no.'],['STATUE','मूर्ती क्र.','Idol no.']]
                .map(([value,mr,en])=><option value={value} key={value}>{t(mr,en)}</option>)}
            </select>
          </label>
          <label>{t('पासून','From')}<input type="date" className="form-control" value={startDate} onChange={event=>setStartDate(event.target.value)}/></label>
          <label>{t('पर्यंत','To')}<input type="date" className="form-control" value={endDate} onChange={event=>setEndDate(event.target.value)}/></label>
          <label>{t('बुकिंग करणारे','Booked by')}
            <select className="form-control" value={ownerFilter} onChange={event=>setOwnerFilter(event.target.value)}>
              <option value="ALL">{t('सर्व कर्मचारी','All employees')}</option>
              {ownerOptions.map(owner=><option value={owner} key={owner}>{owner}</option>)}
            </select>
          </label>
        </div>
      </details>
    </section>
    <BookingRecords rows={filteredBookings} stall={activeStall} resetKey={[search,searchType,startDate,endDate,ownerFilter,statusFilter].join('|')}/>
    {adminUser.role !== 'owner' && <details className="dw-disclosure">
      <summary>{t('निवडलेल्या बुकिंगचा हिशेब','Summary of filtered bookings')}</summary>
      <div className="record-metrics">
        {[[t('निव्वळ जमा','Net received'),stats.totalReceived],[t('रोख','Cash'),stats.totalCash],
          [t('UPI / बँक','UPI / Bank'),stats.totalUpi],[t('बाकी','Outstanding'),stats.totalPending]].map(([label,value])=>
          <div key={label}><small>{label}</small><strong>{formatMoney(value)}</strong></div>)}
      </div>
      {stats.opening>0 && <p>{t('जुनी जमा समाविष्ट','Includes opening balance')} {formatMoney(stats.opening)}</p>}
      <RecordTable columns={ownerColumns} rows={Object.values(stats.ownerMap)} rowKey={row=>row.name}
        caption={t('कर्मचारी हिशेब','Employee collections')}/>
    </details>}
  </div>;
};

export default AllBookingsTab;
