import { useLanguage, LanguageToggle } from "../i18n/LanguageContext";
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminLogin } from '../api/adminApi';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/shared/Alert';

const OwnerAuth = () => {
  const { tr } = useLanguage();
  
  // Login Form Fields
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');


  const [message, setMessage] = useState(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { token, login, activeStall } = useAuth();

  React.useEffect(() => {
    if (token) {
      navigate('/admin/dashboard', { replace: true });
    }
  }, [token, navigate]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    try {
      const res = await adminLogin(loginUsername.trim(), loginPassword);
      if (res && res.access_token) {
        login(res.access_token, res.user);
        navigate('/admin/dashboard', { replace: true });
      } else {
        setMessage({ type: 'error', text: 'लॉगिन अयशस्वी. कृपया युझरनेम व पासवर्ड तपासा.' });
      }
    } catch (err) {
      console.error("Login error:", err);
      setMessage({ 
        type: 'error', 
        text: err.response?.data?.detail || 'युझरनेम किंवा पासवर्ड चुकीचा आहे!' 
      });
    }
    setLoading(false);
  };


  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: 'linear-gradient(180deg, #fdfbf7 0%, #f7f0e3 100%)', padding: '20px' }}>
      <div className="card" style={{ maxWidth: '440px', width: '100%', boxShadow: '0 12px 35px rgba(211, 84, 0, 0.18)', border: '2.5px solid var(--primary)', borderRadius: '18px', background: '#ffffff' }}>
        
        <LanguageToggle className="auth-language"/>
        {/* HEADER BANNER */}
        <div style={{ textAlign: 'center', marginBottom: '22px' }}>
          <h2 style={{ color: 'var(--primary)', margin: 0, fontSize: '24px', fontWeight: '800' }}>
            🌺 {activeStall?.stallName || tr('सदिच्छा कला केंद्र')} 🌺
          </h2>
          <p style={{ color: 'var(--secondary)', fontWeight: 'bold', marginTop: '5px', fontSize: '15px' }}>{tr("गणपती बाप्पा मूर्ती बुकिंग पोर्टल")}</p>
        </div>

        {message && <Alert type={message.type} message={message.text} onClose={() => setMessage(null)} />}

        {/* LOGIN FORM */}
          <form onSubmit={handleLoginSubmit}>
            <div className="form-group">
              <label style={{ fontWeight: 'bold' }}>{tr("लॉगिन युझरनेम (Username) *")}</label>
              <input 
                type="text" 
                className="form-control" 
                placeholder={tr("उदा. shiv123 किंवा rahul")}
                value={loginUsername} 
                onChange={e => setLoginUsername(e.target.value)} 
                required 
              />
            </div>

            <div className="form-group">
              <label style={{ fontWeight: 'bold' }}>{tr("पासवर्ड (Password) *")}</label>
              <input 
                type="password" 
                className="form-control" 
                placeholder={tr("पासवर्ड टाका")}
                value={loginPassword} 
                onChange={e => setLoginPassword(e.target.value)} 
                required 
              />
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '12px', fontSize: '16px', fontWeight: 'bold', marginTop: '10px' }} disabled={loading}>
              {loading ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-right-to-bracket"></i>} {tr(loading ? 'लॉगिन करत आहे...' : 'लॉगिन करा & बुकिंग चालू करा')}
            </button>
          </form>


        <div style={{ textAlign: 'center', marginTop: '20px', borderTop: '1px solid var(--border)', paddingTop: '15px', fontSize: '13px', color: '#7f8c8d' }}>{tr("🔒 सुरक्षित गणपती बाप्पा मूर्ती बुकिंग सिस्टीम")}</div>
      </div>
    </div>
  );
};

export default OwnerAuth;
