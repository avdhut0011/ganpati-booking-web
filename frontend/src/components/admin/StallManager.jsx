import { useLanguage } from "../../i18n/LanguageContext";
import React, { useEffect, useState } from 'react';
import { getStalls, createStall, updateStall } from '../../api/adminApi';
import { useAuth } from '../../context/AuthContext';
import './team.css';
import RecordTable, { StatusBadge } from '../shared/RecordTable';
import RecordDialog from '../shared/RecordDialog';

const empty = { stallName:'', stallNumber:'', locationAddress:'', contactPhone:'', contactEmail:'' };
const fields = [
  ['stallName','स्टॉलचे नाव'], ['stallNumber','स्टॉल क्रमांक'], ['locationAddress','पत्ता'],
  ['contactPhone','संपर्क मोबाईल'], ['contactEmail','ईमेल']
];

export default function StallManager({ openTeam, openStall, onChanged }) {
  const { tr, t } = useLanguage();
  const { activeStall, updateActiveStall } = useAuth();
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(null);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const list = await getStalls();
      setRows(list);
      onChanged(list);
    } catch { setMessage('स्टॉल लोड करता आले नाहीत.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const details = Object.fromEntries(fields.map(([key]) => [key, draft[key].trim()]));
      const res = draft.id
        ? await updateStall(draft.id, { ...details, isActive:draft.isActive })
        : await createStall({ ...details, admin:{
            displayName:draft.name, username:draft.username, password:draft.password
          } });
      if (activeStall.id === res.stall.id) updateActiveStall(res.stall);
      setDraft(null);
      setQuery('');
      setMessage(res.message);
      await load();
    } catch (error) {
      const detail = error.response?.data?.detail;
      setMessage(typeof detail === 'string' ? detail : 'स्टॉल व ॲडमिनचे तपशील तपासा.');
    } finally { setBusy(false); }
  }

  const visible = rows.filter(s => [s.stallName,s.stallCode,s.stallNumber,...s.admins.map(a => a.username)]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="team-page">
    <div className="card team-bar">
      <div><h3>{tr("सर्व स्टॉल · ")}{rows.length}</h3><small>{tr("सक्रिय ")}{rows.filter(s => s.isActive).length}{tr(" · ॲडमिन नेमणे बाकी ")}{rows.filter(s => !s.admins.length).length}</small></div>
      <input className="form-control" aria-label={tr("स्टॉल शोधा")} placeholder={tr("स्टॉल, कोड किंवा ॲडमिन शोधा")} value={query} onChange={e => setQuery(e.target.value)} />
      <button className="btn btn-primary" disabled={busy} onClick={() => { setDraft({...empty,name:'',username:'',password:''}); setMessage(''); }}>{tr("+ नवीन स्टॉल")}</button>
    </div>
    {message && !draft && <div role="status" className="team-warning">{tr(message)}</div>}
    {draft && <RecordDialog title={draft.id?t('स्टॉल संपादन','Edit stall'):t('नवीन स्टॉल व ॲडमिन','New stall and admin')}
      subtitle={draft.id?draft.stallCode:undefined} onClose={()=>{if(!busy)setDraft(null);}}
      footer={<><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setDraft(null)}>{t('रद्द करा','Cancel')}</button>
        <button type="submit" form="stall-form" className="btn btn-primary" disabled={busy}>{t('जतन करा','Save')}</button></>}>
      {message && <p role="status" className="team-warning">{tr(message)}</p>}
      <form id="stall-form" onSubmit={save}>
      <h3>{t('स्टॉल माहिती','Stall details')}</h3>
      <div className="team-fields">
        {fields.map(([key,label]) => <label key={key}>{tr(label)}
          <input className="form-control" type={key==='contactEmail'?'email':'text'} required={!draft.id && key!=='contactEmail'}
            value={draft[key] || ''} onChange={e => setDraft({...draft,[key]:e.target.value})}/>
        </label>)}
      </div>
      {draft.id ? <p><label><input type="checkbox" checked={draft.isActive}
        onChange={e => setDraft({...draft,isActive:e.target.checked})}/>{tr(" स्टॉल सक्रिय")}</label>
        <small>{tr("स्टॉल बंद केल्यास त्याच्या ॲडमिन आणि कर्मचाऱ्यांचा प्रवेश थांबेल.")}</small></p> : <>
        <h3>{tr("स्टॉल ॲडमिन")}</h3>
        <div className="team-fields">
          <label>{tr("पूर्ण नाव")}<input required className="form-control" value={draft.name} onChange={e => setDraft({...draft,name:e.target.value})}/></label>
          <label>{tr("युझरनेम")}<input required className="form-control" autoComplete="off" value={draft.username} onChange={e => setDraft({...draft,username:e.target.value})}/></label>
          <label>{tr("पासवर्ड · किमान १० अक्षरे")}<input required minLength={10} type="password" autoComplete="new-password" className="form-control" value={draft.password} onChange={e => setDraft({...draft,password:e.target.value})}/></label>
        </div>
      </>}
      </form>
    </RecordDialog>}
    <RecordTable caption={t('स्टॉल नोंदवही','Stall directory')} rows={visible} rowKey={row=>row.id} key={query}
      empty={loading?t('लोड होत आहे…','Loading…'):t('स्टॉल सापडला नाही.','No stalls found.')}
      columns={[
        {key:'stallName',label:t('स्टॉलचे नाव','Stall name'),className:'record-wrap',sortValue:row=>row.stallName,render:row=><button type="button" className="record-link" onClick={()=>openStall(row.id)}>{row.stallName}</button>},
        {key:'stallCode',label:t('कोड','Code'),sortValue:row=>row.stallCode},
        {key:'stallNumber',label:t('क्रमांक','Number')},
        {key:'contactPhone',label:t('मोबाईल','Phone')},
        {key:'locationAddress',label:t('पत्ता','Address'),className:'record-wrap'},
        {key:'admins',label:t('ॲडमिन','Admins'),className:'record-wrap',render:row=>row.admins.length?row.admins.map(admin=>admin.displayName).join(', '):<span className="record-due">{t('ॲडमिन नेमा','Assign admin')}</span>},
        {key:'team',label:t('टीम','Team'),className:'record-number',render:row=>row.activeUsers+' / '+row.totalUsers},
        {key:'status',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.isActive?'ACTIVE':'DISABLED'}/>},
        {key:'actions',label:t('कृती','Actions'),render:row=><div className="record-actions">
          <button type="button" disabled={busy} className="btn btn-outline btn-sm" onClick={()=>{setDraft(row);setMessage('');}}>{t('संपादन','Edit')}</button>
          <button type="button" disabled={busy} className="btn btn-outline btn-sm" onClick={()=>openTeam(row.id)}>{t('टीम','Team')}</button>
        </div>}
      ]}/>
  </div>;
}
