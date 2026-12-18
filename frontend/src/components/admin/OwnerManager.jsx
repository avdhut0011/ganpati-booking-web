import { useLanguage } from "../../i18n/LanguageContext";
import React, { useEffect, useState } from 'react';
import { getOwners, createOwner, updateOwner } from '../../api/adminApi';
import { useAuth } from '../../context/AuthContext';
import './team.css';
import RecordTable, { StatusBadge } from '../shared/RecordTable';
import RecordDialog from '../shared/RecordDialog';

const empty = { displayName:'', username:'', role:'owner', isActive:true, password:'' };
const roleLabel = { owner:'कर्मचारी (Staff)', stall_admin:'स्टॉल ॲडमिन' };

export default function OwnerManager({ stalls = [] }) {
  const { tr, t } = useLanguage();
  const { activeStall, adminUser, refreshOwnersList } = useAuth();
  const platform = adminUser.role === 'superadmin';
  const [members, setMembers] = useState([]);
  const [draft, setDraft] = useState(null);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const users = await getOwners();
      setMembers(users);
      const member = new URLSearchParams(window.location.search).get('member');
      if (member && !members.length) {
        const match = users.find(u => u.id === Number(member));
        if (match) edit(match);
      }
    }
    catch { setMessage('टीम माहिती उपलब्ध नाही.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  function edit(user) {
    setMessage('');
    setDraft({ ...user, password:'' });
  }
  const moving = Boolean(draft?.id && draft.stallId !== activeStall.id);
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    if (moving && !window.confirm(tr(`${draft.displayName} यांचे खाते दुसऱ्या स्टॉलवर हलवायचे का? पूर्वीचे व्यवहार मूळ स्टॉलवरच राहतील.`))) return;
    setBusy(true);
    try {
      const changes = { displayName:draft.displayName.trim(), role:draft.role };
      if (draft.password) changes.password = draft.password;
      if (moving) changes.stallId = draft.stallId;
      if (draft.id) {
        await updateOwner(draft.id, { ...changes, isActive:draft.isActive });
      } else {
        await createOwner({ ...changes, username:draft.username.trim() });
      }
      setMessage('खाते जतन झाले.');
      setDraft(null);
      setQuery('');
      await Promise.all([load(), refreshOwnersList()]);
    } catch (error) {
      const detail = error.response?.data?.detail;
      setMessage(typeof detail === 'string' ? detail : 'नाव, युझरनेम व पासवर्ड तपासा.');
    } finally { setBusy(false); }
  }

  const admins = members.filter(m => m.role === 'stall_admin' && m.isActive);
  const last = admins.length === 1 && admins[0].id === draft?.id;
  const visible = members.filter(m => (m.displayName + ' ' + m.username).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="team-page">
    <div className="card team-bar">
      <div><h3>{activeStall.stallName} · {activeStall.stallCode}</h3>
        <small>{admins.length}{tr(" सक्रिय ॲडमिन · ")}{members.filter(m => m.isActive && m.role === 'owner').length}{tr(" सक्रिय कर्मचारी")}</small>
      </div>
      <input className="form-control" aria-label={tr("टीम शोधा")} placeholder={tr("नाव किंवा युझरनेम")} value={query} onChange={e => setQuery(e.target.value)} />
      <button className="btn btn-primary" disabled={busy} onClick={() => edit(empty)}>{tr("+ खाते जोडा")}</button>
    </div>
    {platform && !loading && !admins.length && <div className="team-warning">{tr("या स्टॉलवर ॲडमिन नाही. विद्यमान कर्मचाऱ्याची भूमिका बदला किंवा")}{' '}<button className="btn btn-outline" disabled={busy} onClick={() => edit({...empty, role:'stall_admin'})}>{tr("स्टॉल ॲडमिन जोडा")}</button>
    </div>}
    {message && !draft && <div role="status" className="team-warning">{tr(message)}</div>}
    {draft && <RecordDialog title={draft.id?t('खाते संपादन','Edit account'):t('नवीन खाते','New account')}
      subtitle={activeStall.stallName} onClose={()=>{if(!busy)setDraft(null);}}
      footer={<><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setDraft(null)}>{t('रद्द करा','Cancel')}</button>
        <button type="submit" form="account-form" className="btn btn-primary" disabled={busy}>{t('जतन करा','Save')}</button></>}>
      {message && <p role="status" className="team-warning">{tr(message)}</p>}
      <form id="account-form" onSubmit={save}>
      <div className="team-fields">
        <label>{tr("पूर्ण नाव")}<input className="form-control" required value={draft.displayName} onChange={e => setDraft({...draft,displayName:e.target.value})}/></label>
        <label>{tr("युझरनेम")}<input className="form-control" disabled={!!draft.id} required autoComplete="off" value={draft.username} onChange={e => setDraft({...draft,username:e.target.value})}/></label>
        <label>{tr("भूमिका")}<select className="form-control" disabled={!platform || last || moving} value={draft.role} onChange={e => setDraft({...draft,role:e.target.value})}>
          <option value="owner">{roleLabel.owner}</option>
          {platform && <option value="stall_admin">{roleLabel.stall_admin}</option>}
        </select></label>
        {platform && draft.id && draft.role === 'owner' && members.find(m => m.id === draft.id)?.role === 'owner' &&
          <label>{tr("स्टॉल बदला")}<select className="form-control" value={draft.stallId}
            onChange={e => setDraft({...draft, stallId:Number(e.target.value)})}>
            {stalls.filter(s => s.isActive || s.id === activeStall.id).map(s =>
              <option key={s.id} value={s.id}>{s.stallName} · {s.stallCode}</option>)}
          </select></label>}
        <label>{tr(draft.id && !moving ? 'नवीन पासवर्ड (ऐच्छिक)' : 'पासवर्ड · किमान १० अक्षरे')}
          <input type="password" className="form-control" autoComplete="new-password" required={!draft.id || moving} minLength={10} value={draft.password} onChange={e => setDraft({...draft,password:e.target.value})}/>
        </label>
      </div>
      {draft.id && <p><label><input type="checkbox" checked={draft.isActive} disabled={last} onChange={e => setDraft({...draft,isActive:e.target.checked})}/>{tr(" खाते सक्रिय")}</label></p>}
      {moving && <p className="team-warning">{tr("बदलीसाठी नवीन पासवर्ड द्या. मागील बुकिंग व व्यवहार मूळ स्टॉलवर राहतील.")}</p>}
      {last && <p className="team-warning">{tr("ही भूमिका बदलण्यापूर्वी दुसरा सक्रिय स्टॉल ॲडमिन नेमा.")}</p>}
      </form>
    </RecordDialog>}
    <RecordTable caption={t('टीम नोंदवही','Team directory')} rows={visible} rowKey={row=>row.id} key={query}
      empty={loading?t('लोड होत आहे…','Loading…'):t('खाते सापडले नाही.','No accounts found.')}
      columns={[
        {key:'displayName',label:t('पूर्ण नाव','Full name'),className:'record-wrap',sortValue:row=>row.displayName},
        {key:'username',label:t('युझरनेम','Username'),sortValue:row=>row.username},
        {key:'role',label:t('भूमिका','Role'),render:row=>tr(roleLabel[row.role])},
        {key:'status',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.isActive?'ACTIVE':'DISABLED'}/>},
        {key:'actions',label:t('कृती','Actions'),render:row=>platform || row.role==='owner'?
          <button disabled={busy} className="btn btn-outline btn-sm" onClick={()=>edit(row)}>{t('संपादन','Edit')}</button>:
          <small>{row.id===adminUser.id?t('तुमचे खाते','Your account'):t('स्टॉल ॲडमिन','Stall admin')}</small>}
      ]}/>
  </div>;
}
