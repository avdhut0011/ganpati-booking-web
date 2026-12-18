import { useLanguage } from "../../i18n/LanguageContext";
import React, { useState } from 'react';
import { exportCsv } from '../../api/adminApi';

const ExportPanel = () => {
  const { tr, t } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleExport = async () => {
    setLoading(true);
    setSuccess(false);
    try {
      await exportCsv();
      setSuccess(true);
      setTimeout(() => setSuccess(false), 4000);
    } catch (e) {
      console.error(e);
      alert(tr("डेटा एक्सपोर्ट करताना त्रुटी आली."));
    }
    setLoading(false);
  };

  return <section className="card report-export">
    <div className="record-section-head">
      <div><h2 className="record-section-title">{t('बुकिंग CSV निर्यात','Booking CSV export')}</h2>
        <small>{t('निवडलेल्या स्टॉल आणि हंगामातील सर्व बुकिंग, पेमेंट व ग्राहक तपशील.','All bookings, payments and customer details for the selected stall and season.')}</small></div>
      <button type="button" className="btn btn-primary" disabled={loading} onClick={handleExport}>
        <i className={loading?'fa-solid fa-circle-notch fa-spin':'fa-solid fa-download'} aria-hidden="true"/>
        {loading?t('फाईल तयार होत आहे…','Preparing file…'):t('CSV डाऊनलोड','Download CSV')}
      </button>
    </div>
    {success && <p role="status">{t('CSV डाऊनलोड झाली.','CSV downloaded.')}</p>}
    <details className="record-advanced">
      <summary>{t('समाविष्ट फील्ड','Included fields')}</summary>
      <ul className="export-fields">
        {['बुकिंग आयडी','बुकिंग दिनांक','ग्राहकाचे नाव','मोबाईल क्रमांक','मूर्ती क्रमांक','एकूण रक्कम (₹)','जमा रक्कम (₹)','बाकी रक्कम (₹)','पेमेंट प्रकार','बुकिंग करणारा','सद्यस्थिती','अंतिम भरणा तपशील','रद्दीकरण कारण'].map(field=><li key={field}>{tr(field)}</li>)}
      </ul>
    </details>
  </section>;
};

export default ExportPanel;
