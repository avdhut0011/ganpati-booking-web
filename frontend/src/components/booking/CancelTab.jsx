import { RecordFields, formatMoney, StatusBadge } from '../shared/RecordTable';
import { useLanguage } from "../../i18n/LanguageContext";
import { useAuth } from '../../context/AuthContext';
import { fileLink } from '../../api/client';
import React, { useState } from 'react';
import { searchBooking, cancelBooking, refundBooking, requestId, financialError } from '../../api/bookingApi';
import Alert from '../shared/Alert';
import ConfirmModal from '../shared/ConfirmModal';

const CancelTab = ({ onRefresh, activeOwner, ownersList = [] }) => {
  const { tr, t } = useLanguage();
  const staff = useAuth().adminUser.role==='owner';
  const validOwners = React.useMemo(() => {
    return (ownersList || []).filter(Boolean);
  }, [ownersList]);

  const [query, setQuery] = useState('');
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [successData, setSuccessData] = useState(null);
  const [payload, setPayload] = useState({
    cancellationReason: '',
    cancellationOwner: (activeOwner && validOwners.includes(activeOwner)) ? activeOwner : (validOwners[0] || '')
  });
  const [refund, setRefund] = useState('0');
  const [refundMode, setRefundMode] = useState('CASH');
  const [operationId, setOperationId] = useState('');
  const cancelled = booking?.bookingStatus === 'CANCELLED';
  const retained = (Math.round((booking?.advanceAmount || 0) * 100) - Math.round(Number(refund) * 100)) / 100;
  const [showConfirm, setShowConfirm] = useState(false);

  React.useEffect(() => {
    if (activeOwner && validOwners.includes(activeOwner)) {
      setPayload(prev => ({ ...prev, cancellationOwner: activeOwner }));
    } else if (validOwners.length > 0) {
      setPayload(prev => {
        if (!prev.cancellationOwner || !validOwners.includes(prev.cancellationOwner)) {
          return { ...prev, cancellationOwner: validOwners[0] };
        }
        return prev;
      });
    }
  }, [activeOwner, validOwners]);

  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!query.trim()) {
      setMessage({ type: 'error', text: 'कृपया बुकिंग आयडी किंवा मोबाईल नंबर टाका.' });
      return;
    }
    setLoading(true);
    setMessage(null);
    setSuccessData(null);
    setBooking(null);
    try {
      const res = await searchBooking(query.trim());
      if (res && res.success && res.booking) {
        setBooking(res.booking);
        setRefund('0');
        setRefundMode('CASH');
        setOperationId(requestId());
        setPayload(prev => ({ ...prev, cancellationReason: '' }));
      } else {
        setMessage({ type: 'error', text: res ? res.message : 'माहिती सापडली नाही.' });
      }
    } catch (e) {
      setMessage({ type: 'error', text: 'शोधताना सर्व्हर त्रुटी आली.' });
    }
    setLoading(false);
  };

  const handleCancel = async () => {
    if (!booking) return;
    setShowConfirm(false);
    setLoading(true);
    setMessage(null);
    try {
      const operation = { refundAmount: refund, refundMode, expectedNet: booking.advanceAmount, requestId: operationId };
      const res = cancelled
        ? await refundBooking(booking.bookingId, { ...operation, refundOwner: payload.cancellationOwner, reason: payload.cancellationReason.trim() })
        : await cancelBooking(booking.bookingId, { ...payload, ...operation });
      if (res && res.success) {
        if (res.pending) {
          setMessage({ type:'success', text:res.message });
          setBooking(null);
          setLoading(false);
          return;
        }
        const savedBooking = { ...booking };
        setSuccessData({
          bookingId: savedBooking.bookingId,
          customerName: savedBooking.customerName,
          mobileNumber: savedBooking.mobileNumber,
          statueNumber: savedBooking.statueNumber,
          cancellationOwner: payload.cancellationOwner,
          pdfUrl: fileLink(res.pdfUrl),
          cancellationReason: payload.cancellationReason || 'ग्राहकाची विनंती'
        });

        setMessage({ type: 'success', text: res.message || `बुकिंग ${savedBooking.bookingId} यशस्वीरित्या रद्द करण्यात आले.` });
        setBooking(null);
        setQuery('');
        if (typeof onRefresh === 'function') onRefresh();
      } else {
        setMessage({ type: 'error', text: res ? res.message : 'रद्द करण्यात त्रुटी.' });
      }
    } catch (e) {
      setMessage({ type: 'error', text: financialError(e) });
    }
    setLoading(false);
  };

  return (
    <div className="card entry-page">
      <div className="card-header">
        <div>
          <h2 className="card-title">
            <i className="fa-solid fa-rectangle-xmark" style={{ color: 'var(--danger)' }}></i>
            <span>{tr("बुकिंग रद्द / परतावा")}</span>
          </h2>
          <p className="card-subtitle">{tr("अपरिहार्य कारणास्तव ग्राहकाची मूर्ती बुकिंग सुरक्षितपणे रद्द करा")}</p>
        </div>
      </div>

      {message && <Alert type={message.type} message={message.text} onClose={() => setMessage(null)} />}
      
      {/* SUCCESS NOTIFICATION FOR CANCEL BOOKING */}
      {successData && (
        <div style={{ 
          background: 'var(--danger-bg)', 
          border: '1.5px solid var(--danger-border)', 
          padding: '24px', 
          borderRadius: 'var(--radius-lg)', 
          marginBottom: '28px', 
          boxShadow: 'var(--shadow-md)' 
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ color: 'var(--danger-dark)', margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <i className="fa-solid fa-circle-xmark" style={{ fontSize: '22px', color: 'var(--danger)' }}></i>
              <span>{tr("व्यवहार यशस्वीरीत्या नोंदवला!")}</span>
              {successData.pdfUrl && <a href={successData.pdfUrl} target="_blank" rel="noreferrer">{tr("पावती PDF")}</a>}
            </h3>
            <button type="button" onClick={() => setSuccessData(null)} style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--text-subtle)' }}>✕</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginTop: '16px', background: 'rgba(255,255,255,0.75)', padding: '14px 18px', borderRadius: 'var(--radius-sm)' }}>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("बुकिंग क्रमांक")}</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--danger)' }}>{successData.bookingId}</div>
            </div>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("ग्राहकाचे नाव")}</div>
              <div style={{ fontSize: '15px', fontWeight: 700 }}>{successData.customerName}</div>
            </div>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("मूर्ती क्रमांक")}</div>
              <div style={{ fontSize: '15px', fontWeight: 700 }}>{successData.statueNumber}</div>
            </div>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("रद्द करण्याचे कारण")}</div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-muted)' }}>{successData.cancellationReason}</div>
            </div>
          </div>
        </div>
      )}
      
      {/* SEARCH BAR */}
      <form onSubmit={handleSearch} style={{ display: 'flex', gap: '10px', marginBottom: '24px' }}>
        <div className="input-icon-wrap" style={{ flex: 1 }}>
          <i className="fa-solid fa-magnifying-glass input-icon"></i>
          <input 
            type="text" 
            className="form-control" 
            placeholder={tr("रद्द करण्यासाठी बुकिंग आयडी, मोबाईल किंवा मूर्ती क्र. शोधा")}
            value={query} 
            onChange={e => setQuery(e.target.value)} 
          />
        </div>
        <button type="submit" className="btn btn-primary" style={{ whiteSpace: 'nowrap', padding: '0 24px' }} disabled={loading}>
          {loading ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-magnifying-glass"></i>}
          <span>{tr("शोधा")}</span>
        </button>
      </form>

      {booking && (
        <div className="entry-section">
          <div className="form-section-header" style={{ marginTop: 0, color: 'var(--danger-dark)', borderBottomColor: 'var(--danger-border)' }}>
            <i className="fa-solid fa-triangle-exclamation"></i>
            <span>{tr("रद्द / परताव्यासाठी निवडलेले बुकिंग")}</span>
          </div>
          
          <div className="entry-totals">
            <RecordFields fields={[
              [t('बुकिंग क्र.','Booking no.'),booking.bookingId],
              [t('ग्राहक','Customer'),booking.customerName],
              [t('मोबाईल','Mobile'),booking.mobileNumber],
              [t('मूर्ती क्र.','Idol no.'),booking.statueNumber],
              [t('तारीख','Date'),booking.bookingDate],
              [t('स्थिती','Status'),<StatusBadge status={booking.bookingStatus}/>]
            ]}/>
          </div>

          <div className="record-form-grid" style={{ marginBottom: 16 }}>
            <label>{tr(staff ? 'परताव्याची विनंती (₹)' : 'प्रत्यक्ष परत केलेली रक्कम (₹)')}
              <input className="form-control" type="number" step="0.01" min="0" max={booking.advanceAmount}
                value={refund} onChange={event => setRefund(event.target.value)} />
            </label>
            <label>{tr("परताव्याची पद्धत")}<select className="form-control" value={refundMode} onChange={event => setRefundMode(event.target.value)}>
                <option value="CASH">{tr("रोख")}</option><option value="UPI">UPI</option><option value="BANK">{tr("बँक")}</option>
              </select>
            </label>
          </div>
          <div className="entry-totals">
            <RecordFields fields={[
              [t('सध्या जमा','Currently received'),formatMoney(booking.advanceAmount)],
              [t('परताव्यानंतर शिल्लक','Balance after refund'),formatMoney(retained)]
            ]}/>
          </div>
          <p className="dw-note">{staff?t('मंजुरी मिळाल्यानंतरच परतावा द्या.','Issue the refund after manager approval.'):tr("फक्त दिलेल्या परताव्याची नोंद करा. या प्रणालीतून पैसे पाठवले जात नाहीत.")}</p>
          <div className="form-group">
            <label className="form-label">{tr("रद्द / परताव्याचे कारण ")}<span className="required">*</span></label>
            <textarea 
              className="form-control" 
              placeholder={tr("उदा. ग्राहकाची वैयक्तिक अडचण / मूर्ती बदलली / ऑर्डर रद्द")}
              value={payload.cancellationReason} 
              onChange={e => setPayload({...payload, cancellationReason: e.target.value})} 
              rows="2"
            ></textarea>
          </div>

          <div className="form-group" style={{ marginTop: '16px' }}>
            <label className="form-label">{tr("व्यवहार नोंदवणारे ")}<span className="required">*</span></label>
            <select className="form-control" aria-label={t('व्यवहार नोंदवणारे','Recorded by')}
              value={payload.cancellationOwner} onChange={event=>setPayload({...payload,cancellationOwner:event.target.value})}>
              {validOwners.map(owner=><option key={owner} value={owner}>{owner}</option>)}
            </select>
          </div>

          <button 
            type="button"
            className="btn btn-danger btn-block" 
            onClick={() => setShowConfirm(true)} 
            disabled={loading || refund === '' || Number(refund) < 0 || retained < 0 ||
              !payload.cancellationReason.trim() || (cancelled && Number(refund) <= 0)}
            style={{ padding: '14px', fontSize: '15px', marginTop: '20px' }}
          >
            {loading ? (
              <>
                <i className="fa-solid fa-spinner fa-spin"></i>
                <span>{tr("रद्द करत आहे...")}</span>
              </>
            ) : (
              <>
                <i className="fa-solid fa-trash-can"></i>
                <span>{tr(staff ? 'मंजुरीसाठी पाठवा' : cancelled ? 'परतावा नोंदवा' : 'बुकिंग रद्द करा')}</span>
              </>
            )}
          </button>
        </div>
      )}

      <ConfirmModal 
        isOpen={showConfirm} 
        title={tr(staff ? 'मंजुरीसाठी पाठवायचे का?' : cancelled ? 'परतावा नोंदवायचा का?' : 'बुकिंग रद्द करायचे का?')}
        message={`${booking?.bookingId} • ${booking?.customerName} • परतावा ₹${refund} (${refundMode}) • ठेवलेली रक्कम ₹${retained.toFixed(2)}. ${staff?'मंजुरीपूर्वी पैसे परत देऊ नका.':'ही नोंद कायम राहील.'}`}
        onConfirm={handleCancel}
        onCancel={() => setShowConfirm(false)}
      />
    </div>
  );
};

export default CancelTab;
