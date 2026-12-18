import { useLanguage } from "../../i18n/LanguageContext";
import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { updateStall, changePassword, updateProfile } from '../../api/adminApi';
import Alert from '../shared/Alert';

export default function StallOwnerSettings() {
  const { t } = useLanguage();
  const { logout, activeStall, updateActiveStall, adminUser, setAdminUser } = useAuth();

  const [alert, setAlert] = useState({ message: '', type: 'info' });
  const [stallLoading, setStallLoading] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  // Stall Form
  const [stallForm, setStallForm] = useState({
    stallName: activeStall?.stallName || activeStall?.stall_name || '',
    stallNumber: activeStall?.stallNumber || activeStall?.stall_number || '',
    locationAddress: activeStall?.locationAddress || activeStall?.location_address || '',
    contactPhone: activeStall?.contactPhone || activeStall?.contact_phone || '',
    contactEmail: activeStall?.contactEmail || activeStall?.contact_email || ''
  });

  useEffect(() => {
    if (activeStall) {
      setStallForm({
        stallName: activeStall.stallName || activeStall.stall_name || '',
        stallNumber: activeStall.stallNumber || activeStall.stall_number || '',
        locationAddress: activeStall.locationAddress || activeStall.location_address || '',
        contactPhone: activeStall.contactPhone || activeStall.contact_phone || '',
        contactEmail: activeStall.contactEmail || activeStall.contact_email || ''
      });
    }
  }, [activeStall]);

  // Profile Form
  const [profileName, setProfileName] = useState(adminUser?.display_name || adminUser?.displayName || '');

  useEffect(() => {
    if (adminUser) {
      setProfileName(adminUser.display_name || adminUser.displayName || '');
    }
  }, [adminUser]);

  // Password Form
  const [pwForm, setPwForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: ''
  });

  const handleStallSubmit = async (e) => {
    e.preventDefault();
    setStallLoading(true);
    setAlert({ message: '', type: 'info' });

    try {
      const stallId = activeStall?.id || 1;
      const res = await updateStall(stallId, stallForm);
      if (res.success && res.stall) {
        updateActiveStall(res.stall);
        setAlert({ message: 'स्टॉलची माहिती यशस्वीरीत्या अपडेट झाली!', type: 'success' });
      } else {
        setAlert({ message: res.message || 'स्टॉल माहिती अपडेट करता आली नाही.', type: 'error' });
      }
    } catch (err) {
      console.error(err);
      setAlert({ message: err.response?.data?.detail || 'सर्व्हर त्रुटी निर्माण झाली.', type: 'error' });
    } finally {
      setStallLoading(false);
    }
  };

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    if (!profileName.trim()) {
      setAlert({ message: 'कृपया नाव टाका.', type: 'error' });
      return;
    }
    setProfileLoading(true);
    setAlert({ message: '', type: 'info' });

    try {
      if (adminUser?.id) {
        const res = await updateProfile({ displayName: profileName.trim() });
        setAdminUser(prev => ({ ...prev, ...res }));
        setAlert({ message: 'प्रोफाईलचे नाव अपडेट झाले!', type: 'success' });
      }
    } catch (err) {
      console.error(err);
      setAlert({ message: 'प्रोफाईल नाव अपडेट करताना त्रुटी.', type: 'error' });
    } finally {
      setProfileLoading(false);
    }
  };

  const handlePwSubmit = async (e) => {
    e.preventDefault();
    if (pwForm.new_password !== pwForm.confirm_password) {
      setAlert({ message: 'नवीन पासवर्ड आणि कन्फर्म पासवर्ड जुळत नाहीत.', type: 'error' });
      return;
    }
    setPwLoading(true);
    setAlert({ message: '', type: 'info' });

    try {
      const res = await changePassword({
        current_password: pwForm.current_password,
        new_password: pwForm.new_password
      });
      if (res.success) {
        setAlert({ message: 'पासवर्ड यशस्वीरीत्या बदलला!', type: 'success' });
        logout();
        setPwForm({ current_password: '', new_password: '', confirm_password: '' });
      } else {
        setAlert({ message: res.message || 'सध्याचा पासवर्ड चुकीचा आहे.', type: 'error' });
      }
    } catch (err) {
      console.error(err);
      setAlert({ message: err.response?.data?.detail || 'पासवर्ड बदलताना त्रुटी निर्माण झाली.', type: 'error' });
    } finally {
      setPwLoading(false);
    }
  };

  const stallFields = [
    ['stallName',t('स्टॉलचे नाव','Stall name'),'text'],
    ['stallNumber',t('स्टॉल क्रमांक','Stall number'),'text'],
    ['contactPhone',t('संपर्क मोबाईल','Contact phone'),'tel'],
    ['contactEmail',t('ईमेल','Email'),'email']
  ];
  const passwordFields = [
    ['current_password',t('सध्याचा पासवर्ड','Current password'),'current-password'],
    ['new_password',t('नवीन पासवर्ड','New password'),'new-password'],
    ['confirm_password',t('नवीन पासवर्ड पुन्हा टाका','Confirm new password'),'new-password']
  ];
  return <div className="record-workspace settings-workspace">
    {alert.message && <Alert message={alert.message} type={alert.type} onClose={()=>setAlert({message:'',type:'info'})}/>}
    {adminUser.role !== 'owner' && <section className="card">
      <h2 className="record-section-title">{t('स्टॉल माहिती','Stall details')}</h2>
      <form className="settings-form" onSubmit={handleStallSubmit}>
        <div className="record-form-grid">
          {stallFields.map(([key,label,type])=><label key={key}>{label}
            <input type={type} required={key==='stallName'} className="form-control"
              value={stallForm[key]} onChange={event=>setStallForm({...stallForm,[key]:event.target.value})}/>
          </label>)}
          <label className="settings-wide">{t('पत्ता','Address')}
            <textarea className="form-control" rows={2} value={stallForm.locationAddress}
              onChange={event=>setStallForm({...stallForm,locationAddress:event.target.value})}/>
          </label>
        </div>
        <div className="settings-submit"><button type="submit" className="btn btn-primary" disabled={stallLoading}>{stallLoading?t('जतन होत आहे…','Saving…'):t('स्टॉल माहिती जतन करा','Save stall details')}</button></div>
      </form>
    </section>}
    <section className="card">
      <h2 className="record-section-title">{t('माझे प्रोफाइल','My profile')}</h2>
      <form className="settings-form" onSubmit={handleProfileSubmit}>
        <div className="record-form-grid">
          <label>{t('युझरनेम','Username')}<input className="form-control" readOnly value={adminUser.username || ''}/></label>
          <label>{t('तुमचे नाव','Display name')}<input className="form-control" required value={profileName} onChange={event=>setProfileName(event.target.value)}/></label>
        </div>
        <div className="settings-submit"><button type="submit" className="btn btn-primary" disabled={profileLoading}>{profileLoading?t('जतन होत आहे…','Saving…'):t('नाव जतन करा','Save name')}</button></div>
      </form>
    </section>
    <section className="card">
      <h2 className="record-section-title">{t('पासवर्ड बदला','Change password')}</h2>
      <form className="settings-form" onSubmit={handlePwSubmit}>
        <div className="record-form-grid">
          {passwordFields.map(([key,label,autocomplete])=><label key={key}>{label}
            <input type="password" required className="form-control" autoComplete={autocomplete}
              value={pwForm[key]} onChange={event=>setPwForm({...pwForm,[key]:event.target.value})}/>
          </label>)}
        </div>
        <div className="settings-submit"><button type="submit" className="btn btn-primary" disabled={pwLoading}>{pwLoading?t('पासवर्ड बदलत आहे…','Changing password…'):t('पासवर्ड जतन करा','Save password')}</button></div>
      </form>
    </section>
  </div>;
}
