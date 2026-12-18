import React, { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { fileLink } from '../../api/client';
import RecordTable, { formatMoney, RecordFields, StatusBadge } from '../shared/RecordTable';
import RecordDialog from '../shared/RecordDialog';

function bookingDateValue(booking) {
  const raw = String(booking.bookingDate || '');
  if (raw.includes('/')) {
    const [day, month, year] = raw.split('/');
    if (year && month && day) return year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
  }
  return raw;
}

function whatsappLink(booking, stall) {
  const text =
    '🚩 *' + (stall?.stallName || 'गणपती बाप्पा') + ' - गणपती बाप्पा बुकिंग पावती* 🚩\n\n' +
    'नमस्कार *' + booking.customerName + '* जी,\nआपले गणपती बाप्पा बुकिंग तपशील:\n\n' +
    '🆔 *बुकिंग क्रमांक:* ' + booking.bookingId + '\n' +
    (booking.pdfBillUrl ? '📄 *मराठी बिल PDF (लिंक २४ तास वैध):*\n' + fileLink(booking.pdfBillUrl) + '\n\n' : '') +
    '🌺 *॥ गणपती बाप्पा मोरया ॥* 🌺';
  return 'https://api.whatsapp.com/send?phone=91' + booking.mobileNumber + '&text=' + encodeURIComponent(text);
}

export function BookingDetails({ booking, stall, onClose, onEdit, onDelete }) {
  const { t, tr } = useLanguage();
  const transactions = booking.transactions || [];
  const cancelled = booking.bookingStatus === 'CANCELLED';
  const transactionColumns = [
    {key:'timestamp',label:t('दिनांक व वेळ','Date & time'),render:row=>row.timestamp ? new Date(row.timestamp).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) : '—'},
    {key:'kind',label:t('व्यवहार','Transaction'),render:row=>tr(row.kind)},
    {key:'mode',label:t('पेमेंट पद्धत','Method'),render:row=>tr(row.mode)},
    {key:'collector',label:t('रक्कम घेणारे','Collector'),render:row=>row.collector || '—'},
    {key:'amount',label:t('रक्कम','Amount'),className:'record-number',render:row=>formatMoney(row.amountPaise/100)},
    {key:'reason',label:t('कारण','Reason'),className:'record-wrap',render:row=>row.reason || '—'}
  ];
  return <RecordDialog title={booking.bookingId} subtitle={booking.bookingDate} onClose={onClose}
    footer={<>
      {booking.pdfBillUrl && <>
        <a className="btn btn-outline" href={fileLink(booking.pdfBillUrl)} target="_blank" rel="noreferrer"><i className="fa-solid fa-file-pdf" aria-hidden="true"/> {t('पावती PDF','Receipt PDF')}</a>
        <a className="btn btn-outline" href={whatsappLink(booking,stall)} target="_blank" rel="noreferrer"><i className="fa-brands fa-whatsapp" aria-hidden="true"/> WhatsApp</a>
      </>}
      {onDelete && <button type="button" className="btn btn-danger" onClick={onDelete}>{t('हटवा','Delete')}</button>}
      {onEdit && <button type="button" className="btn btn-primary" onClick={onEdit}>{t('संपादन','Edit booking')}</button>}
    </>}>
    <section className="record-detail-section">
      <h3>{t('ग्राहक व बुकिंग','Customer & booking')}</h3>
      <RecordFields fields={[
        [t('ग्राहकाचे नाव','Customer name'), booking.customerName],
        [t('मोबाईल','Mobile'), booking.mobileNumber],
        [t('ईमेल','Email'), booking.emailId || '—'],
        [t('मूर्ती क्रमांक','Idol number'), booking.statueNumber],
        [t('बुकिंग करणारे','Booked by'), booking.bookedByOwner || '—'],
        [t('स्थिती','Status'), <StatusBadge status={booking.bookingStatus}/>]
      ]}/>
    </section>
    <section className="record-detail-section">
      <h3>{t('आर्थिक तपशील','Payment summary')}</h3>
      <RecordFields fields={[
        [t('एकूण रक्कम','Total amount'), formatMoney(booking.totalAmount)],
        [t('जमा रक्कम','Net received'), formatMoney(booking.advanceAmount)],
        [t('बाकी रक्कम','Outstanding'), formatMoney(booking.balanceAmount)],
        [t('पेमेंट पद्धत','Initial method'), tr(booking.paymentMode || '—')],
        [t('अंतिम पेमेंट','Last payment'), booking.finalPaymentDate || '—'],
        [t('अंतिम रक्कम घेणारे','Last collector'), booking.finalPaymentOwner || '—'],
        [t('अंतिम पेमेंट पद्धत','Last payment method'), tr(booking.finalPaymentMode || '—')]
      ]}/>
      {cancelled && <RecordFields fields={[
        [t('रद्द करणारे','Cancelled by'), booking.cancellationOwner || '—'],
        [t('रद्द करण्याचे कारण','Cancellation reason'), booking.cancellationReason || '—']
      ]}/>}
    </section>
    {!cancelled && <section className="record-detail-section">
      <h3>{t('वितरण','Delivery')}</h3>
      <RecordFields fields={[
        [t('स्थिती','Status'), <StatusBadge status={booking.fulfillment}/>],
        [t('प्रकार','Method'), tr(booking.handoverMethod || '—')],
        [t('नियोजित वेळ','Scheduled time'), booking.scheduledAt ? new Date(booking.scheduledAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) : '—'],
        [t('स्वीकारणारे','Recipient'), booking.recipient || '—'],
        [t('नोंद','Notes'), booking.handoverNote || '—']
      ]}/>
    </section>}
    <section className="record-detail-section">
      <h3>{t('पेमेंट इतिहास','Payment history')} <span className="record-count">{transactions.length}</span></h3>
      <RecordTable rows={transactions} columns={transactionColumns} rowKey={row=>row.id ?? 'opening'}
        pageSize={0} caption={t('पेमेंट इतिहास','Payment history')} empty={t('व्यवहार नाहीत','No transactions recorded')}/>
    </section>
  </RecordDialog>;
}

export default function BookingRecords({ rows, stall, onEdit, onDelete, resetKey = '' }) {
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState(null);
  const selected = rows.find(row=>row.bookingId === selectedId);
  function open(row) { setSelectedId(row.bookingId); }
  function editSelected() {
    setSelectedId(null);
    onEdit(selected);
  }
  function deleteSelected() {
    setSelectedId(null);
    onDelete(selected);
  }
  const columns = [
    {key:'bookingId',label:t('बुकिंग क्र.','Booking no.'),className:'record-id',sortValue:row=>row.bookingId,
      render:row=><button type="button" className="record-link" onClick={()=>open(row)}>{row.bookingId}</button>},
    {key:'bookingDate',label:t('तारीख','Date'),sortValue:bookingDateValue},
    {key:'customerName',label:t('ग्राहक','Customer'),className:'record-wrap',sortValue:row=>row.customerName},
    {key:'mobileNumber',label:t('मोबाईल','Mobile')},
    {key:'statueNumber',label:t('मूर्ती क्र.','Idol no.'),sortValue:row=>row.statueNumber},
    {key:'totalAmount',label:t('एकूण','Total'),className:'record-number',sortValue:row=>Number(row.totalAmount),render:row=>formatMoney(row.totalAmount)},
    {key:'advanceAmount',label:t('जमा','Received'),className:'record-number',sortValue:row=>Number(row.advanceAmount),render:row=>formatMoney(row.advanceAmount)},
    {key:'balanceAmount',label:t('बाकी','Due'),className:'record-number',sortValue:row=>Number(row.balanceAmount),render:row=><strong className={Number(row.balanceAmount)>0?'record-due':''}>{formatMoney(row.balanceAmount)}</strong>},
    {key:'bookingStatus',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.bookingStatus}/>},
    {key:'actions',label:t('कृती','Actions'),render:row=><div className="record-actions">
      <button type="button" className="btn btn-outline btn-sm" onClick={()=>open(row)}>{t('पहा','View')}</button>
      {row.pdfBillUrl && <a className="btn btn-outline btn-sm" href={fileLink(row.pdfBillUrl)} target="_blank" rel="noreferrer"
        title={t('पावती PDF','Receipt PDF')}>PDF</a>}
    </div>}
  ];
  return <>
    <RecordTable key={resetKey} rows={rows} columns={columns} rowKey={row=>row.bookingId}
      caption={t('बुकिंग नोंदी','Booking register')} className="booking-register"
      empty={t('कोणतेही जुळणारे बुकिंग सापडले नाही.','No matching bookings found.')}/>
    {selected && <BookingDetails booking={selected} stall={stall} onClose={()=>setSelectedId(null)}
      onEdit={onEdit && !['DISPATCHED','COMPLETED'].includes(selected.fulfillment) ? editSelected : undefined}
      onDelete={onDelete && !selected.transactions?.length && selected.bookingStatus !== 'CANCELLED' ? deleteSelected : undefined}/>}
  </>;
}
