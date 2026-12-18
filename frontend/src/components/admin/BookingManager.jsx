import { useLanguage } from "../../i18n/LanguageContext";
import { useAuth } from '../../context/AuthContext';
import React, { useState, useEffect, useCallback } from 'react';
import { getAdminBookings, updateBooking, deleteBooking } from '../../api/adminApi';
import Alert from '../shared/Alert';
import ConfirmModal from '../shared/ConfirmModal';
import LoadingSpinner from '../shared/LoadingSpinner';
import BookingRecords from '../booking/BookingRecords';
import RecordDialog from '../shared/RecordDialog';

const BookingManager = ({outstanding}) => {
  const { tr, t } = useLanguage();
  const [query, search] = useState(new URLSearchParams(window.location.search).get('q')||'');
  const { adminUser, activeStall } = useAuth();
  const [status, setStatus] = useState('ALL');
  const [saving, setSaving] = useState(false);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [editingBooking, setEditingBooking] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const fetchBookings = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getAdminBookings();
      setBookings(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setMessage({ type: 'error', text: 'बुकिंग डेटा लोड करताना अडचण आली.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  const handleEditClick = (booking) => {
    setMessage(null);
    setEditingBooking({ ...booking });
  };

  const handleSaveEdit = async () => {
    if (!editingBooking || saving) return;
    setSaving(true);
    try {
      const res = await updateBooking(editingBooking.bookingId, editingBooking);
      if (res && res.success) {
        setMessage({ type: 'success', text: `बुकिंग ${editingBooking.bookingId} अपडेट झाले!` });
        setEditingBooking(null);
        fetchBookings();
      } else {
        setMessage({ type: 'error', text: res ? res.message : 'अपडेट अयशस्वी.' });
      }
    } catch (e) {
      setMessage({ type: 'error', text: e.response?.data?.detail || 'अपडेट करताना त्रुटी आली.' });
    } finally { setSaving(false); }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      const res = await deleteBooking(deleteTarget.bookingId);
      if (res && res.success) {
        setMessage({ type: 'success', text: `बुकिंग ${deleteTarget.bookingId} कायमस्वरूपी हटवले!` });
        setDeleteTarget(null);
        fetchBookings();
      } else {
        setMessage({ type: 'error', text: res ? res.message : 'हटवण्यात त्रुटी.' });
      }
    } catch (e) {
      setMessage({ type: 'error', text: 'हटवताना त्रुटी (फक्त सुपर अॅडमिन हक्क).' });
    }
  };

  const visible = bookings.filter(b =>
    (outstanding || status==='ALL' || b.bookingStatus===status) &&
    (!outstanding || (b.balanceAmount > 0 && b.bookingStatus !== 'CANCELLED')) &&
    [b.customerName,b.mobileNumber,b.bookingId,b.statueNumber].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
  return <div className="record-workspace">
    <section className="card">
      <div className="record-section-head">
        <h2 className="record-section-title">{outstanding?t('बाकी बुकिंग','Outstanding bookings'):t('बुकिंग नोंदवही','Booking register')}</h2>
        <button type="button" className="btn btn-outline btn-sm" onClick={fetchBookings}><i className="fa-solid fa-arrows-rotate" aria-hidden="true"/> {t('रिफ्रेश','Refresh')}</button>
      </div>
      {!outstanding && <div className="record-filter-bar">
        {[['ALL',t('सर्व','All')],['BOOKED',t('बाकी','Outstanding')],['PAID',t('पूर्ण जमा','Paid')],['CANCELLED',t('रद्द','Cancelled')]]
          .map(([key,label])=><button key={key} type="button" aria-pressed={status===key} onClick={()=>setStatus(key)}>
            {label}<span className="record-count">{key==='ALL'?bookings.length:bookings.filter(row=>row.bookingStatus===key).length}</span>
          </button>)}
      </div>}
      <div className="record-toolbar">
        <input type="search" aria-label={t('बुकिंग शोधा','Search bookings')} placeholder={t('नाव / मोबाईल / बुकिंग / मूर्ती','Name / mobile / booking / idol')} value={query} onChange={event=>search(event.target.value)}/>
        <a href="/#payment" className="btn btn-primary">{t('बाकी जमा','Collect payment')}</a>
      </div>
    </section>
    {message && !editingBooking && <Alert type={message.type} message={message.text} onClose={()=>setMessage(null)}/>}
    {loading ? <LoadingSpinner text={tr("लोड होत आहे...")}/> : <BookingRecords rows={visible} stall={activeStall}
      resetKey={query+'|'+status+'|'+outstanding} onEdit={handleEditClick}
      onDelete={adminUser?.role==='superadmin'?setDeleteTarget:undefined}/>}
    {editingBooking && <RecordDialog title={t('बुकिंग संपादन','Edit booking')} subtitle={editingBooking.bookingId}
      onClose={()=>{if(!saving)setEditingBooking(null);}}
      footer={<><button type="button" className="btn btn-outline" disabled={saving} onClick={()=>setEditingBooking(null)}>{t('रद्द करा','Cancel')}</button>
        <button type="submit" form="edit-booking" className="btn btn-primary" disabled={saving}>{t('बदल जतन करा','Save changes')}</button></>}>
      {message && <Alert type={message.type} message={message.text} onClose={()=>setMessage(null)}/>}
      <form id="edit-booking" onSubmit={event=>{event.preventDefault();handleSaveEdit();}} className="record-form-grid">
        <label>{t('ग्राहकाचे नाव','Customer name')}<input type="text" required className="form-control" value={editingBooking.customerName || ''} onChange={event=>setEditingBooking({...editingBooking, customerName:event.target.value})}/></label>
        <label>{t('मोबाईल क्रमांक','Mobile number')}<input type="tel" required className="form-control" value={editingBooking.mobileNumber || ''} onChange={event=>setEditingBooking({...editingBooking,mobileNumber:event.target.value})}/></label>
        <label>{t('मूर्ती क्रमांक','Idol number')}<input type="text" required className="form-control" value={editingBooking.statueNumber || ''} onChange={event=>setEditingBooking({...editingBooking,statueNumber:event.target.value})}/></label>
        <label>{t('एकूण रक्कम (₹)','Total amount (₹)')}<input type="number" min="0" step="0.01" required disabled={editingBooking.bookingStatus!=='BOOKED'} className="form-control" value={editingBooking.totalAmount || 0} onChange={event=>setEditingBooking({...editingBooking,totalAmount:Number(event.target.value)})}/></label>
        <label>{t('जमा रक्कम (₹)','Received (₹)')}<input readOnly className="form-control" value={editingBooking.advanceAmount}/></label>
        <label>{t('स्थिती','Status')}<input readOnly className="form-control" value={tr(editingBooking.bookingStatus)}/></label>
      </form>
    </RecordDialog>}
    <ConfirmModal isOpen={!!deleteTarget} title={tr("⚠️ कायमस्वरूपी हटवा")}
      message={`तुम्हाला नक्की बुकिंग ${deleteTarget?.bookingId} कायमस्वरूपी हटवायचे आहे का?`}
      onConfirm={handleDeleteConfirm} onCancel={()=>setDeleteTarget(null)}/>
  </div>;
};

export default BookingManager;
