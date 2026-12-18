import { RecordFields, formatMoney } from '../shared/RecordTable';
import { useLanguage } from "../../i18n/LanguageContext";
import { fileLink } from '../../api/client';
import { financialError } from '../../api/bookingApi';
import React, { useState, useRef } from 'react';
import { getInventory } from '../../api/operations';
import { createBooking } from '../../api/bookingApi';
import Alert from '../shared/Alert';

const NewBookingForm = ({ onRefresh, bookings, activeOwner, ownersList = [], activeStall }) => {
  const { tr, t } = useLanguage();
  const [inventory, setInventory] = useState([]);
  React.useEffect(() => {
    getInventory().then(setInventory).catch(() => setInventory([]));
  }, [bookings]);
  const validOwners = React.useMemo(() => {
    return (ownersList || []).filter(Boolean);
  }, [ownersList]);

  const [formData, setFormData] = useState({
    bookingDate: new Date().toLocaleDateString('en-GB'),
    customerName: '',
    mobileNumber: '',
    emailId: '',
    statueNumber: '',
    totalAmount: '',
    advanceAmount: '',
    paymentMode: 'कॅश',
    bookedByOwner: activeOwner || '',
    statueImageBase64: ''
  });

  React.useEffect(() => {
    if (activeOwner && validOwners.includes(activeOwner)) {
      setFormData(prev => ({ ...prev, bookedByOwner: activeOwner }));
    } else if (validOwners.length > 0) {
      setFormData(prev => {
        if (!prev.bookedByOwner || !validOwners.includes(prev.bookedByOwner)) {
          return { ...prev, bookedByOwner: validOwners[0] };
        }
        return prev;
      });
    }
  }, [activeOwner, validOwners]);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [successData, setSuccessData] = useState(null);
  const [dupWarning, setDupWarning] = useState('');
  
  // Camera state
  const [showCameraModal, setShowCameraModal] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));

    if (name === 'statueNumber') {
      const item = inventory.find(i => i.number.toLowerCase() === value.trim().toLowerCase());
      if (item?.status === 'BLOCKED') {
        setDupWarning('ही मूर्ती विक्रीसाठी उपलब्ध नाही.');
        return;
      }
      if (item?.status === 'AVAILABLE' && item.price) {
        setFormData(prev => ({ ...prev, totalAmount: item.price }));
      }
      const isDup = (bookings || []).some(b => 
        String(b.statueNumber || b.statue_number || '').trim().toLowerCase() === String(value).trim().toLowerCase() && 
        (b.bookingStatus || b.status) !== 'CANCELLED'
      );
      setDupWarning(isDup ? '⚠️ सावधान! हा मूर्ती क्रमांक आधीच बुक झाला आहे.' : '');
    }
  };

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData(prev => ({ ...prev, statueImageBase64: reader.result }));
      };
      reader.readAsDataURL(file);
    }
  };

  // Live Camera Capture Logic
  const startCamera = async () => {
    setShowCameraModal(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Camera access error:", err);
      alert(tr("कॅमेरा सुरू करताना त्रुटी आली. कृपया कॅमेरा परवानगी (Permission) तपासा."));
      setShowCameraModal(false);
    }
  };

  const capturePhoto = () => {
    if (videoRef.current) {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      setFormData(prev => ({ ...prev, statueImageBase64: dataUrl }));
      stopCamera();
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setShowCameraModal(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (dupWarning) {
      setMessage({ type: 'error', text: 'कृपया दुसरा मूर्ती क्रमांक टाका.' });
      return;
    }
    setLoading(true);
    setMessage(null);
    setSuccessData(null);
    try {
      const res = await createBooking(formData);
      if (res && res.success) {
        const savedMobile = formData.mobileNumber;
        const savedCustomer = formData.customerName;
        const resolvedPdfUrl = fileLink(res.pdfUrl);
        
        setSuccessData({
          bookingId: res.bookingId,
          pdfUrl: resolvedPdfUrl,
          pdfBase64: res.pdfBase64 || '',
          balanceAmount: res.balanceAmount,
          mobileNumber: savedMobile,
          customerName: savedCustomer
        });
        
        setMessage({ type: 'success', text: res.message || `बुकिंग यशस्वीरित्या नोंदवले गेले! आयडी: ${res.bookingId}` });
        
        // Reset form input
        setFormData({
          bookingDate: new Date().toLocaleDateString('en-GB'),
          customerName: '',
          mobileNumber: '',
          emailId: '',
          statueNumber: '',
          totalAmount: '',
          advanceAmount: '',
          paymentMode: 'कॅश',
          bookedByOwner: (activeOwner && validOwners.includes(activeOwner)) ? activeOwner : (validOwners[0] || ''),
          statueImageBase64: ''
        });

        // Trigger refresh of all bookings list
        if (typeof onRefresh === 'function') {
          onRefresh();
        }
      } else {
        setMessage({ type: 'error', text: res ? res.message : 'त्रुटी आली.' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: financialError(err) });
    }
    setLoading(false);
  };

  const getWhatsappLink = () => {
    if (!successData) return '#';
    const pdfFullLink = successData.pdfUrl;

    const text = 
      `🚩 *${activeStall?.stallName || 'गणपती बाप्पा'} - गणपती बाप्पा बुकिंग पावती* 🚩\n\n` +
      `नमस्कार *${successData.customerName}* जी,\n` +
      "आपले गणपती बाप्पा बुकिंग यशस्वीरीत्या नोंदवले गेले आहे!\n\n" +
      `🆔 *बुकिंग क्रमांक:* ${successData.bookingId}\n` +
      (successData.pdfUrl ? `📄 *मराठी बिल PDF (लिंक २४ तास वैध):*\n${pdfFullLink}\n\n` : '') +
      "🌺 *॥ गणपती बाप्पा मोरया ॥* 🌺";
    return `https://api.whatsapp.com/send?phone=91${successData.mobileNumber}&text=${encodeURIComponent(text)}`;
  };

  const total = parseFloat(formData.totalAmount) || 0;
  const advance = parseFloat(formData.advanceAmount) || 0;
  const balance = Math.max(0, total - advance);

  return (
    <div className="card entry-page">
      <div className="card-header">
        <div>
          <h2 className="card-title">
            <i className="fa-solid fa-pen-to-square" style={{ color: 'var(--primary)' }}></i>
            <span>{tr("नवीन बुकिंग")}</span>
          </h2>
        </div>
      </div>

      {message && <Alert type={message.type} message={message.text} onClose={() => setMessage(null)} />}
      
      {/* SUCCESS NOTIFICATION & PDF BILL BANNER */}
      {successData && (
        <div style={{ 
          background: 'linear-gradient(135deg, #ECFDF5 0%, #E0F2FE 100%)', 
          border: '1.5px solid var(--success-border)', 
          padding: '24px', 
          borderRadius: 'var(--radius-lg)', 
          marginBottom: '28px', 
          boxShadow: 'var(--shadow-md)' 
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ color: 'var(--success-dark)', margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <i className="fa-solid fa-circle-check" style={{ fontSize: '22px', color: 'var(--success)' }}></i>
              <span>{tr("बुकिंग नोंदणी यशस्वी झाली!")}</span>
            </h3>
            <button 
              type="button" 
              onClick={() => setSuccessData(null)} 
              style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--text-subtle)' }}
            >
              ✕
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginTop: '16px', background: 'rgba(255,255,255,0.7)', padding: '14px 18px', borderRadius: 'var(--radius-sm)' }}>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("बुकिंग क्रमांक")}</div>
              <div style={{ fontSize: '17px', fontWeight: 800, color: 'var(--primary)' }}>{successData.bookingId}</div>
            </div>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("ग्राहकाचे नाव")}</div>
              <div style={{ fontSize: '15px', fontWeight: 700 }}>{successData.customerName}</div>
            </div>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("मोबाईल नंबर")}</div>
              <div style={{ fontSize: '15px', fontWeight: 600 }}>📞 {successData.mobileNumber}</div>
            </div>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>{tr("शिल्लक बाकी")}</div>
              <div style={{ fontSize: '17px', fontWeight: 800, color: 'var(--primary)' }}>₹ {parseFloat(successData.balanceAmount || 0).toLocaleString('en-IN')}</div>
            </div>
          </div>
          
          <div style={{ display: 'flex', gap: '12px', marginTop: '18px', flexWrap: 'wrap' }}>
            {successData.pdfUrl && (<a
              href={successData.pdfUrl} 
              target="_blank" 
              rel="noreferrer" 
              className="btn btn-primary" 
            >
              <i className="fa-solid fa-file-pdf"></i>
              <span>{tr("मराठी PDF बिल डाऊनलोड / प्रिंट")}</span>
            </a>)}

            <a 
              href={getWhatsappLink()} 
              target="_blank" 
              rel="noreferrer" 
              className="btn btn-whatsapp" 
            >
              <i className="fa-brands fa-whatsapp" style={{ fontSize: '17px' }}></i>
              <span>{tr("WhatsApp वर पावती पाठवा")}</span>
            </a>
          </div>
        </div>
      )}

      {/* CAMERA CAPTURE MODAL */}
      {showCameraModal && (
        <div className="modal-overlay">
          <div className="modal-dialog" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3 className="modal-title">
                <i className="fa-solid fa-camera" style={{ color: 'var(--primary)', marginRight: '8px' }}></i>{tr("मूर्तीचा लाईव्ह फोटो घ्या")}</h3>
              <button type="button" onClick={stopCamera} style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <div className="modal-body" style={{ textAlign: 'center' }}>
              <div style={{ background: '#000', borderRadius: 'var(--radius-sm)', overflow: 'hidden', height: '280px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <video ref={videoRef} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }}></video>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={stopCamera}>{tr("रद्द करा")}</button>
              <button type="button" className="btn btn-primary" onClick={capturePhoto}>
                <i className="fa-solid fa-camera"></i>{tr("फोटो सेव्ह करा")}</button>
            </div>
          </div>
        </div>
      )}

      <form className="entry-form" onSubmit={handleSubmit}>
        <section className="entry-section">
          <h3 className="entry-section-title">{t('ग्राहकाची माहिती','Customer details')}</h3>

        <div className="grid-3">
          <div className="form-group">
            <label className="form-label" htmlFor="entry-bookingDate">{tr("दिनांक ")}<span className="required">*</span></label>
            <div className="input-icon-wrap">
              <i className="fa-regular fa-calendar input-icon"></i>
              <input type="text" className="form-control" id="entry-bookingDate" name="bookingDate" value={formData.bookingDate} onChange={handleChange} required />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="entry-customerName">{tr("ग्राहकाचे नाव ")}<span className="required">*</span></label>
            <div className="input-icon-wrap">
              <i className="fa-solid fa-user input-icon"></i>
              <input type="text" className="form-control" id="entry-customerName" name="customerName" placeholder={tr("उदा. अमित देशपांडे")} value={formData.customerName} onChange={handleChange} required />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="entry-mobileNumber">{tr("मोबाईल क्रमांक ")}<span className="required">*</span></label>
            <div className="input-icon-wrap">
              <i className="fa-solid fa-phone input-icon"></i>
              <input type="tel" className="form-control" id="entry-mobileNumber" name="mobileNumber" placeholder={tr("१० अंकी मोबाईल नंबर")} pattern="[0-9]{10}" value={formData.mobileNumber} onChange={handleChange} required />
            </div>
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="entry-emailId">{tr("ईमेल (ऐच्छिक)")}</label>
          <div className="input-icon-wrap">
            <i className="fa-regular fa-envelope input-icon"></i>
            <input type="email" className="form-control" id="entry-emailId" name="emailId" placeholder={tr("उदा. example@gmail.com")} value={formData.emailId} onChange={handleChange} />
          </div>
        </div>

        </section>
        <section className="entry-section">
          <h3 className="entry-section-title">{t('मूर्तीची माहिती','Idol details')}</h3>

        <div className="grid-2">
          <div className="form-group">
            <label className="form-label" htmlFor="entry-statueNumber">{tr("मूर्ती क्रमांक ")}<span className="required">*</span></label>
            <div className="input-icon-wrap">
              <i className="fa-solid fa-tag input-icon"></i>
              <input type="text" className="form-control" list="available-statues" id="entry-statueNumber" name="statueNumber" placeholder={tr("उदा. M-108 किंवा लालबाग-०१")} value={formData.statueNumber} onChange={handleChange} required />
              <datalist id="available-statues">
                {inventory.filter(item => item.status === 'AVAILABLE').map(item =>
                  <option key={item.number} value={item.number}>{item.description} · ₹{item.price}</option>)}
              </datalist>
            </div>
            {dupWarning && (
              <div className="alert alert-error" style={{ marginTop: '8px', padding: '8px 12px', fontSize: '12px' }}>
                <i className="fa-solid fa-triangle-exclamation"></i>
                <span>{tr(dupWarning)}</span>
              </div>
            )}
          </div>

          <div className="form-group">
            <label className="form-label">{tr("मूर्तीचा फोटो (ऐच्छिक)")}</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input type="file" className="form-control" accept="image/*" onChange={handleImageChange} style={{ flex: 1 }} />
              <button type="button" className="btn btn-outline" onClick={startCamera} title={tr("कॅमेरा उघडा")}>
                <i className="fa-solid fa-camera" style={{ color: 'var(--primary)' }}></i>
                <span>{tr("कॅमेरा")}</span>
              </button>
            </div>
          </div>
        </div>

        {formData.statueImageBase64 && (
          <div style={{ margin: '8px 0 16px 0' }}>
            <div className="photo-preview-wrap">
              <img src={formData.statueImageBase64} alt={tr("Statue Preview")} className="photo-preview-img" />
              <button 
                type="button" 
                className="photo-remove-btn" 
                onClick={() => setFormData(prev => ({ ...prev, statueImageBase64: '' }))}
                title={tr("फोटो काढा")}
              >
                ✕
              </button>
            </div>
          </div>
        )}

        </section>
        <section className="entry-section">
          <h3 className="entry-section-title">{t('रक्कम व पेमेंट','Payment details')}</h3>

        <div className="grid-2">
          <div className="form-group">
            <label className="form-label" htmlFor="entry-totalAmount">{tr("एकूण रक्कम (₹) ")}<span className="required">*</span></label>
            <div className="input-icon-wrap">
              <i className="fa-solid fa-calculator input-icon"></i>
              <input type="number" className="form-control" id="entry-totalAmount" name="totalAmount" placeholder="0" value={formData.totalAmount} onChange={handleChange} required min="0" step="0.01" />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="entry-advanceAmount">{tr("आता जमा (₹) ")}<span className="required">*</span></label>
            <div className="input-icon-wrap">
              <i className="fa-solid fa-hand-holding-dollar input-icon"></i>
              <input type="number" className="form-control" id="entry-advanceAmount" name="advanceAmount" placeholder="0" value={formData.advanceAmount} onChange={handleChange} required min="0" step="0.01" />
            </div>
          </div>
        </div>

        <div className="entry-totals">
          <RecordFields fields={[
            [t('एकूण रक्कम','Total amount'),formatMoney(total)],
            [t('आता जमा','Received now'),formatMoney(advance)],
            [t('शिल्लक बाकी','Outstanding'),<strong className={balance>0?'record-due':''}>{formatMoney(balance)}</strong>]
          ]}/>
        </div>

        {/* PAYMENT MODE TILES */}
        <div className="form-group" style={{ marginTop: '18px' }}>
          <label className="form-label">{tr("पेमेंट पद्धत ")}<span className="required">*</span></label>
          <div className="radio-tiles-grid">
            {[
              { id: 'कॅश', icon: 'fa-solid fa-money-bill-wave', label: 'कॅश (Cash)' },
              { id: 'UPI', icon: 'fa-solid fa-qrcode', label: 'UPI / QR' },
              { id: 'ऑनलाईन', icon: 'fa-solid fa-building-columns', label: 'ऑनलाईन (Bank)' }
            ].map(item => (
              <button type="button" aria-pressed={formData.paymentMode === item.id}
                key={item.id}
                className={`radio-tile-card ${formData.paymentMode === item.id ? 'selected' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, paymentMode: item.id }))}
              >
                <i className={`${item.icon} radio-tile-icon`}></i>
                <span className="radio-tile-label">{tr(item.label)}</span>
              </button>
            ))}
          </div>
        </div>

        {/* BOOKED BY OWNER TILES */}
        {(validOwners.length !== 1 || formData.bookedByOwner !== validOwners[0]) && <div className="form-group" style={{ marginTop: '18px' }}>
          <label className="form-label">{tr("बुकिंग नोंदवणारे ")}<span className="required">*</span></label>
          <select className="form-control" aria-label={tr("बुकिंग नोंदवणारे")} name="bookedByOwner"
            value={formData.bookedByOwner} onChange={handleChange} required>
            <option value="">{tr("निवडा")}</option>
            {validOwners.map(owner => <option key={owner} value={owner}>{owner}</option>)}
          </select>
        </div>}

        </section>
        <div className="entry-submit">
        <button 
          type="submit" 
          className="btn btn-primary btn-block" 
          style={{ padding: '14px', fontSize: '15.5px', marginTop: '24px' }} 
          disabled={loading}
        >
          {loading ? (
            <>
              <i className="fa-solid fa-spinner fa-spin"></i>
              <span>{tr("नोंदणी करत आहे...")}</span>
            </>
          ) : (
            <>
              <i className="fa-solid fa-check-circle"></i>
              <span>{tr("बुकिंग जतन करा व पावती तयार करा")}</span>
            </>
          )}
        </button>
        </div>
      </form>
    </div>
  );
};

export default NewBookingForm;
