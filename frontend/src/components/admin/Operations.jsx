import { useLanguage } from "../../i18n/LanguageContext";
import React, { useEffect, useState } from 'react';
import { operations, getInventory } from '../../api/operations';
import { getAllBookings } from '../../api/bookingApi';
import { useAuth } from '../../context/AuthContext';
import './operations.css';
import RecordTable, { formatMoney, StatusBadge, RecordFields } from '../shared/RecordTable';
import RecordDialog from '../shared/RecordDialog';

const labels = {
  AVAILABLE: 'उपलब्ध', RESERVED: 'आरक्षित', BLOCKED: 'विक्री बंद', DELIVERED: 'वितरित',
  PENDING: 'प्रतीक्षेत', READY: 'तयार', DISPATCHED: 'रवाना', COMPLETED: 'सुपूर्द'
};
const stamp = value => value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';
const errorText = error => typeof error.response?.data?.detail === 'string'
  ? error.response.data.detail : 'माहिती जतन किंवा लोड करता आली नाही. तपशील तपासा.';

function useSelectYear() {
  const { tr } = useLanguage();
  const {switchStall,activeStall}=useAuth();
  return year=>switchStall(activeStall.id,year).catch(()=>window.alert(tr('हंगाम बदलता आला नाही')));
}

export function SeasonSelect() {
  const { tr } = useLanguage();
  const selectYear=useSelectYear();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    operations.get('/seasons').then(r => setData(r.data)).catch(e => setError(errorText(e)));
  }, []);
  if (!data) return <div role="status">{tr(error)}</div>;
  return <div className="ops-season">
    <label>{tr("उत्सव हंगाम")}<select value={data.selected} onChange={e => selectYear(e.target.value)}>
        {data.years.map(y => <option key={y} value={y}>{y}{tr(y === data.active ? ' · सक्रिय' : '')}</option>)}
      </select>
    </label>
    {data.active !== data.selected && <small>{tr("जुना हंगाम · नवीन बुकिंग बंद")}</small>}
    {data.active !== data.selected && <button className="btn btn-outline" onClick={() => selectYear(data.active)}>{tr("सक्रिय हंगाम")}</button>}
  </div>;
}

const emptyItem = { number: '', description: '', price: '', blocked: false };

function Inventory({ active, stalls }) {
  const { tr, t } = useLanguage();
  const [editing, setEditing] = useState(false);
  const {adminUser,activeStall}=useAuth();
  const [target,choose]=useState('');
  async function transfer(number) {
    if (!window.confirm(number+' → '+stalls.find(s=>s.id===Number(target))?.stallName+'?')) return;
    setSaving(true);
    try {
      await operations.post('/transfer',null,{params:{number,target}});
      setItem(emptyItem);
      setMessage(number+' · हस्तांतरण झाले');
      await load();
    } catch(e) {setMessage(errorText(e));}
    finally {setSaving(false);}
  }
  const [items, setItems] = useState([]);
  const [item, setItem] = useState(emptyItem);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const load = () => getInventory().then(setItems).catch(e => setMessage(errorText(e)));
  useEffect(() => { load(); }, []);
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await operations.put('/inventory', { ...item, price: item.price || 0 });
      setMessage(`मूर्ती ${item.number} जतन झाली.`);
      setEditing(false);
      setItem(emptyItem);
      await load();
    } catch (e) { setMessage(errorText(e)); }
    finally { setSaving(false); }
  }
  return <>
    <div className="record-section-head"><h2 className="record-section-title">{t('मूर्ती नोंदवही','Inventory register')}</h2>{active && <button type="button" className="btn btn-primary" onClick={()=>{setItem(emptyItem);setMessage('');setEditing(true);}}>{t('+ मूर्ती जोडा','+ Add idol')}</button>}</div>
    <div className="record-filter-bar">{['', 'AVAILABLE', 'RESERVED', 'DELIVERED', 'BLOCKED'].map(status =>
      <button key={status} aria-pressed={filter === status} onClick={() => setFilter(status)}>
        {tr(labels[status] || 'सर्व')} · {items.filter(i => !status || i.status === status).length}
      </button>)}</div>
    {active && editing && <RecordDialog title={t('मूर्ती तपशील','Idol details')} onClose={()=>{if(!saving)setEditing(false);}}
      footer={<><button type="button" className="btn btn-outline" disabled={saving} onClick={()=>setEditing(false)}>{t('रद्द करा','Cancel')}</button>
        <button type="submit" form="idol-form" className="btn btn-primary" disabled={saving}>{t('जतन करा','Save')}</button></>}>
      {message && <p role="status">{tr(message)}</p>}
      <form id="idol-form" className="record-form-grid" onSubmit={save}>
      <label>{tr("मूर्ती क्र.")}<input required maxLength={100} value={item.number} onChange={e => setItem({...item, number:e.target.value})} /></label>
      <label>{tr("वर्णन")}<input maxLength={300} value={item.description} onChange={e => setItem({...item, description:e.target.value})} /></label>
      <label>{tr("किंमत ₹")}<input type="number" min="0" step="0.01" value={item.price} onChange={e => setItem({...item, price:e.target.value})} /></label>
      <label><input type="checkbox" checked={item.blocked} onChange={e => setItem({...item, blocked:e.target.checked})} />{tr(" विक्री बंद")}</label>
      </form>
    </RecordDialog>}
    {!editing && <p role="status">{tr(message)}</p>}
    <div className="record-toolbar">
    {active && adminUser.role==='superadmin' && <label>{tr("स्टॉक हस्तांतरण")}<select value={target} onChange={e=>choose(e.target.value)}>
        <option value="">{tr("स्टॉल निवडा")}</option>
        {stalls.filter(s=>s.id!==activeStall.id && s.isActive).map(s=><option key={s.id} value={s.id}>{s.stallName}</option>)}
      </select>
    </label>}
    <input type="search" aria-label={tr("मूर्ती शोधा")} placeholder={tr("मूर्ती क्र. किंवा वर्णन शोधा")} value={search} onChange={e => setSearch(e.target.value)} />
    </div>
    <RecordTable caption={t('मूर्ती साठा','Inventory')} rowKey={row=>row.number} key={filter+'|'+search}
      rows={items.filter(i=>(!filter||i.status===filter)&&(i.number+' '+i.description).toLowerCase().includes(search.toLowerCase()))}
      columns={[
        {key:'number',label:t('मूर्ती क्र.','Idol no.'),sortValue:row=>row.number},
        {key:'description',label:t('वर्णन','Description'),className:'record-wrap'},
        {key:'price',label:t('किंमत','Price'),className:'record-number',sortValue:row=>row.price,render:row=>formatMoney(row.price)},
        {key:'status',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.status}/>},
        {key:'bookingId',label:t('बुकिंग क्र.','Booking no.')},
        {key:'actions',label:t('कृती','Actions'),render:row=><div className="record-actions">
          {!row.bookingId&&active&&<button type="button" className="btn btn-outline btn-sm" onClick={()=>{setItem({...row,blocked:row.status==='BLOCKED'});setMessage('');setEditing(true);}}>{t('संपादन','Edit')}</button>}
          {target&&row.status==='AVAILABLE'&&<button type="button" className="btn btn-outline btn-sm" disabled={saving} onClick={()=>transfer(row.number)}>{t('हस्तांतरण','Transfer')}</button>}
        </div>}
      ]}/>
  </>;
}

function Handover() {
  const { tr, t } = useLanguage();
  const [view, setView] = useState(null);
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => getAllBookings().then(data => setRows(data.filter(b => b.bookingStatus !== 'CANCELLED')))
    .catch(e => setMessage(errorText(e)));
  useEffect(() => { load(); }, []);
  function edit(b) {
    setMessage('');
    setDraft({ id:b.bookingId, name:b.customerName, expectedStatus:b.fulfillment, status:b.fulfillment,
      method:b.handoverMethod, scheduledAt:b.scheduledAt?.slice(0,16) || '', note:b.handoverNote || '',
      recipient:'', paid:b.bookingStatus === 'PAID' });
  }
  async function save(e) {
    e.preventDefault();
    if (draft.status === 'COMPLETED' && !window.confirm(tr(`${draft.id} · ${draft.recipient} यांना मूर्ती दिली आहे? ही नोंद अंतिम आहे.`))) return;
    setBusy(true);
    try {
      await operations.patch('/handover/' + encodeURIComponent(draft.id), {
        ...draft, scheduledAt:draft.scheduledAt ? draft.scheduledAt + ':00+05:30' : null
      });
      setDraft(null);
      setMessage('वितरण नोंद जतन झाली.');
      await load();
    } catch (e) { setMessage(errorText(e)); }
    finally { setBusy(false); }
  }
  return <>
    <div className="ops-row">
      <input aria-label={tr("बुकिंग शोधा")} placeholder={tr("बुकिंग, मूर्ती किंवा नाव")} value={search} onChange={e => setSearch(e.target.value)} />
      <select aria-label={tr("वितरण स्थिती")} value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">{tr("सर्व स्थिती")}</option>
        {['PENDING','READY','DISPATCHED','COMPLETED'].map(k => <option key={k} value={k}>{tr(labels[k])}</option>)}
      </select>
      <button onClick={load}>{tr("रिफ्रेश")}</button>
    </div>
    <p role="status">{tr(message)}</p>
    {draft && <RecordDialog title={t('वितरण नोंद','Delivery record')} subtitle={draft.id+' · '+draft.name}
      onClose={()=>{if(!busy)setDraft(null);}}
      footer={<><button type="button" disabled={busy} className="btn btn-outline" onClick={()=>setDraft(null)}>{t('रद्द करा','Cancel')}</button>
        <button type="submit" form="delivery-form" className="btn btn-primary" disabled={busy}>{t('जतन करा','Save')}</button></>}>
      {message && <p role="status">{tr(message)}</p>}
      <form id="delivery-form" onSubmit={save}>
      {!draft.paid && <p>{tr("पूर्ण पेमेंटनंतरच मूर्ती रवाना किंवा सुपूर्द करता येईल.")}</p>}
      <div className="record-form-grid">
        <label>{tr("प्रकार")}<select value={draft.method} disabled={draft.expectedStatus === 'DISPATCHED'}
          onChange={e => setDraft({...draft, method:e.target.value, status:draft.expectedStatus})}>
          <option value="PICKUP">{tr("स्टॉलवरून")}</option><option value="DELIVERY">{tr("घरपोच")}</option>
        </select></label>
        <label>{tr("नियोजित वेळ (IST)")}<input type="datetime-local" value={draft.scheduledAt} onChange={e => setDraft({...draft, scheduledAt:e.target.value})} /></label>
        <label>{tr("स्थिती")}<select value={draft.status} onChange={e => setDraft({...draft, status:e.target.value})}>
          {['PENDING','READY','DISPATCHED','COMPLETED'].filter(s =>
            (draft.paid || ['PENDING','READY'].includes(s)) && (s !== 'DISPATCHED' || draft.method === 'DELIVERY') &&
            (draft.expectedStatus !== 'DISPATCHED' || ['DISPATCHED','COMPLETED'].includes(s))
          ).map(s => <option key={s} value={s}>{tr(labels[s])}</option>)}
        </select></label>
        <label>{tr("पत्ता / सूचना")}<input value={draft.note} maxLength={500} onChange={e => setDraft({...draft,note:e.target.value})}/></label>
        {draft.status === 'COMPLETED' && <label>{tr("स्वीकारणाऱ्याचे नाव")}<input required maxLength={150} value={draft.recipient} onChange={e => setDraft({...draft,recipient:e.target.value})}/></label>}
      </div>
    </form></RecordDialog>}
    <RecordTable caption={t('वितरण नोंदवही','Delivery register')} rowKey={row=>row.bookingId} key={filter+'|'+search}
      rows={rows.filter(b=>(!filter||b.fulfillment===filter)&&[b.bookingId,b.customerName,b.statueNumber,b.mobileNumber].join(' ').toLowerCase().includes(search.toLowerCase()))}
      columns={[
        {key:'bookingId',label:t('बुकिंग क्र.','Booking no.'),render:row=><button type="button" className="record-link" onClick={()=>setView(row)}>{row.bookingId}</button>},
        {key:'statueNumber',label:t('मूर्ती क्र.','Idol no.')},
        {key:'customerName',label:t('ग्राहक','Customer'),className:'record-wrap'},
        {key:'mobileNumber',label:t('मोबाईल','Mobile')},
        {key:'balanceAmount',label:t('बाकी','Due'),className:'record-number',sortValue:row=>row.balanceAmount,render:row=>formatMoney(row.balanceAmount)},
        {key:'method',label:t('पद्धत','Method'),render:row=>tr(row.handoverMethod==='DELIVERY'?'घरपोच':'स्टॉलवरून')},
        {key:'scheduledAt',label:t('नियोजित वेळ · IST','Scheduled · IST'),sortValue:row=>row.scheduledAt,render:row=>stamp(row.scheduledAt)},
        {key:'status',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.fulfillment}/>},
        {key:'actions',label:t('कृती','Actions'),render:row=>row.completedAt?<button type="button" className="btn btn-outline btn-sm" onClick={()=>setView(row)}>{t('पहा','View')}</button>:
          <button type="button" className="btn btn-outline btn-sm" onClick={()=>edit(row)}>{t('नोंद करा','Record')}</button>}
      ]}/>
    {view && <RecordDialog title={view.bookingId} subtitle={view.customerName} onClose={()=>setView(null)}
      footer={!view.completedAt&&<button type="button" className="btn btn-primary" onClick={()=>{setView(null);edit(view);}}>{t('नोंद करा','Record')}</button>}>
      <RecordFields fields={[
        [t('मूर्ती क्र.','Idol no.'),view.statueNumber],[t('मोबाईल','Mobile'),view.mobileNumber],
        [t('स्थिती','Status'),<StatusBadge status={view.fulfillment}/>],[t('नियोजित वेळ','Scheduled'),stamp(view.scheduledAt)],
        [t('सूचना','Instructions'),view.handoverNote||'—'],[t('स्वीकारणारे','Recipient'),view.recipient||'—'],
        [t('पूर्ण वेळ','Completed time'),stamp(view.completedAt)],[t('वितरण करणारे','Completed by'),view.completedBy||'—']
      ]}/>
    </RecordDialog>}
  </>;
}

function History() {
  const { tr, t } = useLanguage();
  const [selected, setSelected] = useState(null);
  const [id, setId] = useState('');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState('');
  async function load(before) {
    try {
      const bookingId = before ? query : id;
      const { data } = await operations.get('/history', { params:{ bookingId, before } });
      setRows(old => before ? [...old, ...data] : data);
      setQuery(bookingId);
      setMore(data.length === 100);
      setError('');
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { load(); }, []);
  return <>
    <form className="ops-row" onSubmit={e => {e.preventDefault(); load();}}>
      <input aria-label={tr("बुकिंग आयडी")} value={id} placeholder={tr("बुकिंग आयडी")} onChange={e => setId(e.target.value)} />
      <button>{tr("शोधा")}</button>
    </form>
    {tr(error) || (!rows.length && <p>{tr("बदलांची नोंद उपलब्ध नाही.")}</p>)}
    <RecordTable caption={t('बुकिंग इतिहास','Booking history')} rows={rows} rowKey={row=>row.id}
      columns={[
        {key:'time',label:t('वेळ · IST','Time · IST'),render:row=>stamp(row.time)},
        {key:'bookingId',label:t('बुकिंग क्र.','Booking no.')},
        {key:'action',label:t('कृती','Action'),render:row=>tr(row.action)},
        {key:'actor',label:t('वापरकर्ता','User')},
        {key:'actorId',label:t('वापरकर्ता आयडी','User ID')},
        {key:'changes',label:t('बदल','Changes'),render:row=><button type="button" className="btn btn-outline btn-sm" onClick={()=>setSelected(row)}>{t('पहा','View')} ({Object.keys(row.changes).length})</button>}
      ]}/>
    {selected&&<RecordDialog title={selected.bookingId} subtitle={tr(selected.action)+' · '+selected.actor} onClose={()=>setSelected(null)}>
      <RecordTable caption={t('बदल','Changes')} pageSize={0} rows={Object.entries(selected.changes).map(([field,[from,to]])=>({field,from,to}))} rowKey={row=>row.field}
        columns={[
          {key:'field',label:t('फील्ड','Field'),render:row=>tr(row.field)===row.field?row.field.replaceAll('_',' '):tr(row.field)},
          {key:'from',label:t('पूर्वी','Before'),className:'record-wrap',render:row=>['booking_status','fulfillment','handover_method','payment_mode','final_payment_mode'].includes(row.field)?tr(String(row.from??'—')):String(row.from??'—')},
          {key:'to',label:t('नंतर','After'),className:'record-wrap',render:row=>['booking_status','fulfillment','handover_method','payment_mode','final_payment_mode'].includes(row.field)?tr(String(row.to??'—')):String(row.to??'—')}
        ]}/>
    </RecordDialog>}
    {more && <button onClick={() => load(rows.at(-1).id)}>{tr("आणखी नोंदी")}</button>}
  </>;
}

function Setup({ adminUser, backupOnly }) {
  const { tr, t } = useLanguage();
  const selectYear=useSelectYear();
  const [year,setYear] = useState(adminUser.activeYear + 1);
  const [backup,setBackup] = useState(null);
  const [message,setMessage] = useState('');
  useEffect(() => {
    if (!backupOnly || adminUser.role !== 'superadmin') return;
    operations.get('/backup').then(r => setBackup(r.data)).catch(e => setMessage(errorText(e)));
  }, []);
  async function activate(e) {
    e.preventDefault();
    if (!window.confirm(tr(`${year} हंगाम सक्रिय करायचा का? इतर हंगामात नवीन बुकिंग बंद होईल.`))) return;
    try {
      await operations.put('/seasons/' + year);
      selectYear(year);
    } catch(e) { setMessage(errorText(e)); }
  }
  return <>
    {!backupOnly && <><h3>{tr("सक्रिय हंगाम · ")}{adminUser.activeYear}</h3>
    <p>{tr("हंगाम बदलल्यावर मागील बुकिंग, हिशेब व साठा कायम राहतील. नवीन हंगामात स्वतंत्र साठा नोंदवा.")}</p>
    <form className="ops-row" onSubmit={activate}>
      <input aria-label={tr("हंगामाचे वर्ष")} type="number" min="2000" max="2100" value={year} required onChange={e => setYear(e.target.value)} />
      <button className="btn btn-primary">{tr("हंगाम सक्रिय करा")}</button>
    </form></>}
    {backup && <div className="record-workspace">
      <h3 className="record-section-title">{t('बॅकअप स्थिती','Backup status')}</h3>
      <RecordFields fields={[
        [t('स्वयंचलित बॅकअप','Automatic backup'),<StatusBadge status={backup.automatic?'ACTIVE':'DISABLED'}/>],
        [t('शेवटचा बॅकअप · IST','Last backup · IST'),stamp(backup.latest)],
        [t('एकूण बॅकअप','Total backups'),backup.count]
      ]}/>
      {backup.failed && <strong role="alert">{tr("शेवटचा प्रयत्न अयशस्वी झाला. सर्व्हर लॉग तपासा.")}</strong>}
    </div>}
    <p role="status">{tr(message)}</p>
  </>;
}

export default function Operations({tab,stalls}) {
  const { adminUser } = useAuth();
  return <section className="card ops">
    {tab === 'inventory' && <Inventory stalls={stalls} active={adminUser.season === adminUser.activeYear}/>}
    {tab === 'handover' && <Handover/>}
    {tab === 'history' && <History/>}
    {['setup','backup'].includes(tab) && <Setup backupOnly={tab==='backup'} adminUser={adminUser}/>}
  </section>;
}
