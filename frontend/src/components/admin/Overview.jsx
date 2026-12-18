import { useLanguage } from "../../i18n/LanguageContext";
import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authenticatedClient } from '../../api/client';
import { getStats } from '../../api/adminApi';
import DailyClosing from './DailyClosing';
import RecordTable, { StatusBadge, formatMoney } from '../shared/RecordTable';

const api = authenticatedClient('/api/dashboard');
const currency = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2});
const money = paise => currency.format(paise/100);
const date = offset => new Date(Date.now()+19800000-offset*86400000).toISOString().slice(0,10);
const message = e => typeof e.response?.data?.detail==='string'?e.response.data.detail:'Unable to load or save data. Please retry.';
const root = '/admin/dashboard/';
function useData(path) {
  const [result,set] = useState({});
  useEffect(()=>{
    let active=true;
    api.get(path).then(r=>{if(active)set({path,data:r.data});})
      .catch(e=>{if(active)set({path,error:message(e)});});
    return ()=>{active=false;};
  },[path]);
  return result.path===path?result:{};
}

function Trend({trend,t}) {
  const days=trend.slice(-14);
  const max=Math.max(1,...days.map(d=>Math.abs(d[1])));
  return <section className="dw-panel"><h3>{t('निव्वळ जमा','Net receipts')}</h3>
    <small>{t('शेवटचे १४ व्यवहार दिवस','Last 14 transaction days')} · IST</small>
    {!days.length?<p>{t('व्यवहार नाहीत','No transactions')}</p>:<div className="dw-chart">
      {days.map(([d,n])=><div key={d} title={d+' · '+money(n)}>
        <span>{money(n)}</span><i style={{height:Math.max(2,100*Math.abs(n)/max),background:n<0?'#b53727':undefined}}/>
        <small>{d.slice(5).split('-').reverse().join('/')}</small>
      </div>)}
    </div>}
  </section>;
}

export function Overview({global,manager,stalls,open,user,t}) {
  const { tr } = useLanguage();
  const [params,set] = useSearchParams();
  const year=global?params.get('year')||user.activeYear:user.season;
  const period=params.get('period') || (global?'season':'today');
  const stall=global?params.get('stall')||'':user.stall.id;
  const range={today:[date(0),date(0)],yesterday:[date(1),date(1)],week:[date(6),date(0)],month:[date(29),date(0)],
    custom:[params.get('start'),params.get('end')]}[period]||[];
  const query=new URLSearchParams({year});
  if(stall) query.set('stall',stall);
  if(range[0]) query.set('start',range[0]);
  if(range[1]) query.set('end',range[1]);
  const [revision,refresh]=useState(0);
  const {data,error}=useData('/overview?'+query+'&revision='+revision);
  const change=(k,v)=>{const next=new URLSearchParams(params);v?next.set(k,v):next.delete(k);set(next,{replace:true});};
  const rows=data?.rows||[];
  const sum=k=>rows.reduce((a,r)=>a+r[k],0);
  const cards=manager?[
    [t('निव्वळ जमा','Net received'),money(sum('net'))],
    [t('एकूण व्यवसाय','Booking value'),money(sum('business'))],
    [t('बाकी','Outstanding'),money(sum('outstanding'))],
    [t('बुकिंग','Bookings'),sum('bookings')],
    [t('वितरण बाकी','Awaiting handover'),sum('pickups')],
    [t('परतावे','Refunds'),money(sum('refunds'))],
    [t('सक्रिय कर्मचारी','Active team'),sum('employees')],
    global?[t('सक्रिय स्टॉल','Active stalls'),rows.filter(r=>r.active).length]:[t('रद्द','Cancelled'),sum('cancellations')]
  ]:[[t('माझी जमा','My net receipts'),money(sum('net'))],[t('रोख','Cash'),money(sum('cash'))],['UPI',money(sum('upi'))],[t('बँक','Bank'),money(sum('bank'))]];
  return <>
    <div className="desk-tools overview-filters">
      {global && <>
        <select aria-label={tr("Stall filter")} value={stall} onChange={e=>change('stall',e.target.value)}>
          <option value="">{t('सर्व स्टॉल','All stalls')}</option>
          {stalls.map(s=><option key={s.id} value={s.id}>{s.stallName} · {s.stallCode}</option>)}
        </select>
        <select aria-label={tr("Season")} value={year} onChange={e=>change('year',e.target.value)}>
          {(data?.years||[year]).map(y=><option key={y}>{y}</option>)}
        </select>
      </>}
      <select aria-label={tr("Date range")} value={period} onChange={e=>change('period',e.target.value)}>
        {Object.entries({season:t('पूर्ण हंगाम','Full season'),today:t('आज','Today'),yesterday:t('काल','Yesterday'),week:t('७ दिवस','7 days'),month:t('३० दिवस','30 days'),custom:t('तारीख निवडा','Custom')})
          .map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
      {period==='custom' && ['start','end'].map(k=><input key={k} aria-label={tr(k)} type="date" value={params.get(k)||''} onChange={e=>change(k,e.target.value)}/>)}

    </div>
    {global ? <div className="dw-actions platform-actions">
      {[[root+'stalls','store',t('स्टॉल सांभाळा','Manage stalls')],[root+'search','magnifying-glass',t('बुकिंग शोधा','Find booking')],
        [root+'users','users',t('टीम सांभाळा','Manage users')]].map(([url,icon,label])=>
        <Link key={url} to={url}><i className={'fa-solid fa-'+icon} aria-hidden="true"/>{tr(label)}</Link>)}
    </div> : <div className="dw-actions">
      {[[ '/', 'plus',t('नवीन बुकिंग','New booking')],['/#payment','indian-rupee-sign',t('बाकी जमा','Collect payment')],
        [root+'handover','truck',t('वितरण','Handover')],['/#search','magnifying-glass',t('शोध व पावती','Search & receipt')]]
        .map(([url,icon,label])=><Link key={url} to={url}><i className={'fa-solid fa-'+icon}/>{tr(label)}</Link>)}
    </div>}
    {error?<p role="alert">{tr(error)}</p>:!data?<p role="status">{tr("Loading…")}</p>:<>
      <div className="dw-cards">{cards.slice(0,4).map(([k,v])=><article key={k}><small>{k}</small><strong>{v}</strong></article>)}</div>
      {!manager && <StaffCount t={t} day={data.today}/>}
      {manager && data.reviews.length>0 && <Reviews {...{data,open,t,global}} refresh={()=>refresh(x=>x+1)}/>}
      {manager && (data.pending.length>0 || rows.some(r=>r.active&&!r.managers)) && <section className="dw-panel dw-alert">
        <h3>{t('लक्ष देणे आवश्यक','Needs attention')}</h3>
        {rows.filter(r=>r.active&&!r.managers).map(r=><button key={r.id} onClick={()=>open(r.id,'team')}>{r.name} · {t('ॲडमिन नेमा','Assign admin')} →</button>)}
        {data.pending.map(c=><button key={c.id} onClick={()=>open(c.stallId,'closing',data.year,'?day='+c.day)}>
          {rows.find(r=>r.id===c.stallId)?.name} · {c.day} · {t('मंजुरी बाकी','Closing pending')} · {currency.format(c.counted-c.expected)} →</button>)}
      </section>}
      {manager && <details className="dw-disclosure dw-metrics">
        <summary>{t('अधिक आकडेवारी','More figures')}</summary>
        <div className="dw-cards">{cards.slice(4).map(([k,v])=><article key={k}><small>{k}</small><strong>{v}</strong></article>)}</div>
        <p className="dw-note">{t('व्यवसाय व बाकी बुकिंग तारखेनुसार, जमा व परतावे व्यवहार तारखेनुसार. टीम व स्टॉल सद्यस्थितीनुसार.',
        'Booking value and outstanding use booking dates. Receipts and refunds use transaction dates. Team and stall counts are current.')}</p></details>}
      {global && <section className="dw-panel">
        <div className="dw-section-head"><h3>{t('स्टॉलनुसार व्यवसाय','Stall performance')}</h3><details className="dw-export"><summary>{t('निर्यात','Export')}</summary>
          <button onClick={()=>download('stalls-'+year,rows.map(r=>({...r,year,
            start:range[0]||'',end:range[1]||'',business:r.business/100,outstanding:r.outstanding/100,
            net:r.net/100,refunds:r.refunds/100,cash:r.cash/100,upi:r.upi/100,bank:r.bank/100,unknown:r.unknown/100})))}>{tr("↓ CSV · INR")}</button>
          <button onClick={()=>window.print()}>{tr("Print / PDF")}</button>
        </details></div>
        <RecordTable caption={t('स्टॉलनुसार व्यवसाय','Stall performance')} rows={rows} rowKey={row=>row.id}
          columns={[
            {key:'name',label:t('स्टॉल','Stall'),sortValue:row=>row.name,render:row=><button type="button" className="record-link" onClick={()=>open(row.id,'detail',data.year,'?'+params)}>{row.name}</button>},
            {key:'bookings',label:t('बुकिंग','Bookings'),className:'record-number',sortValue:row=>row.bookings},
            {key:'net',label:t('जमा','Received'),className:'record-number',sortValue:row=>row.net,render:row=>money(row.net)},
            {key:'outstanding',label:t('बाकी','Due'),className:'record-number',sortValue:row=>row.outstanding,render:row=><button type="button" className="record-link" onClick={()=>open(row.id,'outstanding',data.year)}>{money(row.outstanding)}</button>},
            {key:'status',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.active?'ACTIVE':'DISABLED'}/>}
          ]}/>

      </section>}
      <details className="dw-disclosure">
        <summary>{t('जमेचा तपशील','Collection details')}</summary>
        <div className="dw-pair">
        <Trend trend={data.trend} t={t}/>
        <section className="dw-panel"><h3>{t('पद्धतीनुसार निव्वळ जमा','Net by payment method')}</h3>
          {['cash','upi','bank','unknown'].map(k=>(k!=='unknown'||sum(k)!==0) && <div className="dw-mode" key={k}>
            <span>{tr(k.toUpperCase())}</span><strong>{money(sum(k))}</strong>
            <meter min={0} max={Math.max(1,...['cash','upi','bank','unknown'].map(m=>Math.abs(sum(m))))} value={Math.abs(sum(k))}/>
          </div>)}
        </section>
        </div>
      </details>
      <details className="dw-disclosure">
        <summary>{t('अलीकडील व्यवहार','Recent activity')}</summary>
        <RecordTable rows={data.events.slice(0,10)} rowKey={row=>row.id} pageSize={0}
          caption={t('अलीकडील व्यवहार','Recent activity')} columns={[
            {key:'code',label:t('बुकिंग क्र.','Booking no.')},
            {key:'action',label:t('कृती','Action'),render:row=>tr(row.action)},
            {key:'stall',label:t('स्टॉल','Stall')},
            {key:'actor',label:t('वापरकर्ता','User')},
            {key:'time',label:t('वेळ · IST','Time · IST'),render:row=>new Date(row.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}
          ]}/>
      </details>
    </>}
  </>;
}

export function Directory({stalls,open,t}) {
  const { tr } = useLanguage();
  const {data,error}=useData('/users');
  const [q,search]=useState('');
  const [role,filter]=useState('');
  const [stall,select]=useState('');
  const [status,show]=useState('');
  const labels={owner:'Staff',stall_admin:'Stall Admin',superadmin:'Super Admin'};
  const list=(data||[]).filter(u=>(!role||u.role===role)&&(!stall||String(u.stallId)===stall)&&
    (!status||String(u.isActive)===status)&&(u.displayName+' '+u.username).toLowerCase().includes(q.toLowerCase()));
  return <section className="dw-panel">
    <div className="desk-tools">
      <input type="search" placeholder={t('नाव / युझरनेम','Name / username')} value={q} onChange={e=>search(e.target.value)}/>
      <select aria-label={tr("Stall")} onChange={e=>select(e.target.value)}><option value="">{tr("All stalls")}</option>
        {stalls.map(s=><option key={s.id} value={s.id}>{s.stallName}</option>)}</select>
      <details className="desk-filter-more">
        <summary>{t('अधिक फिल्टर','More filters')}{(role||status) && ' •'}</summary>
        <div className="desk-extra-filters">
          <select aria-label={tr("Role")} value={role} onChange={e=>filter(e.target.value)}><option value="">{tr("All roles")}</option>
            {Object.keys(labels).map(k=><option key={k} value={k}>{tr(labels[k])}</option>)}</select>
          <select aria-label={tr("Status")} value={status} onChange={e=>show(e.target.value)}><option value="">{tr("All statuses")}</option>
            <option value="true">{tr("Active")}</option><option value="false">{tr("Disabled")}</option></select>
        </div>
      </details>
      {stall && <button onClick={()=>open(stall,'team')}>+ {t('खाते जोडा','Add account')}</button>}
    </div>
    {tr(error)||(!data?tr('Loading…'):
      <RecordTable caption={t('वापरकर्ते','Users')} rows={list} rowKey={row=>row.id} key={[q,role,stall,status].join('|')}
        columns={[
          {key:'displayName',label:t('नाव','Name'),className:'record-wrap',sortValue:row=>row.displayName},
          {key:'username',label:t('युझरनेम','Username'),sortValue:row=>row.username},
          {key:'role',label:t('भूमिका','Role'),render:row=>tr(labels[row.role])},
          {key:'stall',label:t('स्टॉल','Stall'),className:'record-wrap',render:row=>row.role==='superadmin'?tr('All'):stalls.find(s=>s.id===row.stallId)?.stallName||'—'},
          {key:'lastLogin',label:t('शेवटचे लॉगिन','Last login'),sortValue:row=>row.lastLogin,render:row=>row.lastLogin?new Date(row.lastLogin).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—'},
          {key:'status',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.isActive?'ACTIVE':'DISABLED'}/>},
          {key:'actions',label:t('कृती','Actions'),render:row=>row.role!=='superadmin'&&<button type="button" className="btn btn-outline btn-sm" onClick={()=>open(row.stallId,'team',null,'?member='+row.id)}>{t('संपादन','Edit')}</button>}
        ]}/>)}
  </section>;
}

export function Closing({platform,t}) {
  const [params,set]=useSearchParams();
  const day=params.get('day')||date(0);
  return <ClosingForm key={day} {...{platform,t,day}} onDay={day=>set({day})}/>;
}

function ClosingForm({day,onDay,platform,t}) {
  const { tr } = useLanguage();
  const [daily,load]=useState(null);
  const [record,save]=useState(null);
  const [counted,setCounted]=useState('');
  const [notes,write]=useState('');
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const path='/closing/'+day;
  const counts=useData('/counts/'+day);
  async function reopen() {
    const reason=window.prompt(t('हिशेब पुन्हा उघडण्याचे कारण','Reason for reopening this day'));
    if (!reason?.trim()) return;
    wait(true);
    try {
      save((await api.post(path+'/reopen',{reason,approvedAt:record.approvedAt})).data);
      fail('');
    } catch(e) {fail(message(e));}
    finally {wait(false);}
  }
  useEffect(()=>{
    let current=true;
    Promise.all([getStats(day),api.get(path)]).then(([stats,{data}])=>{
      if(!current) return;
      load(stats.daily);
      save(data);
      setCounted(data?.counted??'');
      write(data?.remarks||'');
    }).catch(e=>{if(current)fail(message(e));});
    return ()=>{current=false;};
  },[day]);
  async function send(approve) {
    if(approve && !window.confirm(t('मंजुरीनंतर या दिवसाचे नवीन आर्थिक व्यवहार बंद होतील. पुढे जायचे का?',
      'Approval blocks further payments and refunds for this stall, season and day. Continue?'))) return;
    wait(true);
    fail('');
    try {
      const result=approve?await api.post(path+'/approve',null,{params:{submitted:record.submittedAt.slice(0,-1)}})
        :await api.put(path,{counted,remarks:notes});
      save(result.data);
      write(result.data.remarks);
      load((await getStats(day)).daily);
    } catch(e) {fail(message(e));}
    finally {wait(false);}
  }
  const locked=!!record?.approvedAt;
  const unchanged=record && Number(counted)===record.counted && notes===record.remarks;
  return <>
    {error && <p role="alert">{tr(error)} <button onClick={()=>window.location.reload()}>{tr("Reload")}</button></p>}
    {daily && <>
      {counts.error && <p role="alert">{tr(counts.error)}</p>}
      {!!counts.data?.length && <section className="dw-panel">
        <h3>{t('कर्मचारी रोख जमा','Staff cash counts')}</h3>
        <RecordTable caption={t('कर्मचारी रोख जमा','Staff cash counts')} rows={counts.data} rowKey={row=>row.id} pageSize={0}
          columns={[
            {key:'name',label:t('कर्मचारी','Employee')},
            {key:'counted',label:t('प्रत्यक्ष रोख','Counted cash'),className:'record-number',render:row=>currency.format(row.counted)},
            {key:'expected',label:t('अपेक्षित रोख','Expected cash'),className:'record-number',render:row=>currency.format(daily.owners.find(o=>o.id===row.id)?.cash||0)},
            {key:'variance',label:t('फरक','Difference'),className:'record-number',render:row=>currency.format(row.counted-(daily.owners.find(o=>o.id===row.id)?.cash||0))},
            {key:'notes',label:t('नोंद','Notes'),className:'record-wrap'}
          ]}/>
      </section>}
      <DailyClosing {...{daily,onDay,counted,setCounted}} locked={busy||locked}/>
      <form className="dw-panel" onSubmit={e=>{e.preventDefault();send(false);}}>
        {record && <p>{t('सादर केले','Submitted by')} {record.submittedBy} · {currency.format(record.counted)} /
          {currency.format(record.expected)} · {locked?tr('Approved')+' · '+record.approvedBy:tr('Pending review')}</p>}
        <label>{t('फरकाचे कारण / नोंद','Variance reason / notes')}
          <textarea className="form-control" maxLength={500} disabled={busy||locked} value={notes} onChange={e=>write(e.target.value)}/></label>
        {locked && platform && <button type="button" disabled={busy} onClick={reopen}>{t('कारणासह पुन्हा उघडा','Reopen with reason')}</button>}
        {!locked && <div className="desk-tools">
          <button className="btn btn-primary" disabled={busy||counted===''}>{t('हिशेब सादर करा','Submit count')}</button>
          {platform && record && <button type="button" disabled={busy||!unchanged||counted===''} className="btn btn-outline"
            onClick={()=>send(true)}>{t('मंजूर करा','Approve closing')}</button>}
        </div>}
      </form>
    </>}
  </>;
}

function Reviews({data,global,open,t,refresh}) {
  const { tr } = useLanguage();
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  async function decide(row,accept) {
    if(!window.confirm((accept?tr('Approve'):tr('Decline'))+' '+tr(row.operation)+' · '+row.code+' · '+money(row.amount)+' '+tr(row.mode)+'?')) return;
    wait(true);
    try {
      await api.post('/reviews/'+row.id,null,{params:{accept}});
      refresh();
    } catch(e){fail(message(e));}
    finally {wait(false);}
  }
  return <section className="dw-panel dw-alert">
    <h3>{t('रद्द व परतावा विनंत्या','Cancellation and refund requests')}</h3>
    {error && <p role="alert">{tr(error)}</p>}
    {data.reviews.map(r=><div className="dw-event" key={r.id}>
      <b>{r.code} · {tr(r.operation)}</b><span>{r.requester} · {money(r.amount)} {tr(r.mode)} · {r.reason}</span>
      {global?<button onClick={()=>open(r.stallId,'detail',data.year)}>{data.rows.find(s=>s.id===r.stallId)?.name} →</button>:<>
        <button disabled={busy} onClick={()=>decide(r,true)}>{t('मंजूर','Approve')}</button>
        <button disabled={busy} onClick={()=>decide(r,false)}>{t('नाकारा','Decline')}</button>
      </>}
    </div>)}
  </section>;
}

export function Activity() {
  const { tr } = useLanguage();
  const [pages,go]=useState([]);
  const {data,error}=useData('/activity'+(pages.length?'?before='+pages.at(-1):''));
  return <section className="dw-panel">
    {tr(error) || (!data?tr('Loading…'):<RecordTable caption={tr('Admin activity')} rows={data} rowKey={row=>row.id} pageSize={0}
      columns={[
        {key:'time',label:tr('Time · IST'),render:row=>new Date(row.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})},
        {key:'actor',label:tr('User')},{key:'stall',label:tr('Stall')},
        {key:'action',label:tr('Action'),render:row=>tr(row.action)},
        {key:'subject',label:tr('Details'),className:'record-wrap'}
      ]}/>)}
    <div className="desk-tools">
      {!!pages.length && <button onClick={()=>go(pages.slice(0,-1))}>{tr("← Newer")}</button>}
      {data?.length===50 && <button onClick={()=>go([...pages,data.at(-1).id])}>{tr("Older →")}</button>}
    </div>
  </section>;
}

function download(name,rows) {
  if(!rows.length) return;
  const keys=Object.keys(rows[0]);
  function escape(value) {
    const raw=String(value??'');
    const prefix=typeof value==='string' && /^\s*[=+@-]/.test(raw)?"'":'';
    return '"'+prefix+raw.replaceAll('"','""')+'"';
  }
  const csv=[keys.join(','),...rows.map(r=>keys.map(k=>escape(r[k])).join(','))].join('\r\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  link.download=name+'.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export function Explorer({stalls,open,t}) {
  const { tr } = useLanguage();
  const [params,set]=useSearchParams();
  const [q,search]=useState(params.get('q')||'');
  const {data,error}=useData('/bookings?'+params);
  const page=Number(params.get('page')||1);
  function change(k,v) {
    const next=new URLSearchParams(params);
    next.delete('page');
    if(v) next.set(k,v); else next.delete(k);
    set(next);
  }
  return <section className="dw-panel">
    <form className="desk-tools" onSubmit={e=>{e.preventDefault();change('q',q);}}>
      <input type="search" maxLength={120} value={q} placeholder={t('नाव / मोबाईल / मूर्ती','Name, phone, idol or booking')} onChange={e=>search(e.target.value)}/>
      <button className="btn btn-primary">{t('शोधा','Search')}</button>
      <select aria-label={tr("Stall")} value={params.get('stall')||''} onChange={e=>change('stall',e.target.value)}>
        <option value="">{tr("All stalls")}</option>{stalls.map(s=><option value={s.id} key={s.id}>{s.stallName}</option>)}
      </select>
      <details className="desk-filter-more">
        <summary>{t('अधिक फिल्टर','More filters')}{(params.get('category')||params.get('year')) && ' •'}</summary>
        <div className="desk-extra-filters">
      <select aria-label={tr("Status")} value={params.get('category')||''} onChange={e=>change('category',e.target.value)}>
        <option value="">{tr("All statuses")}</option>
        {Object.entries({outstanding:'Outstanding',pending:'Pending delivery',refunds:'Refunds',CANCELLED:'Cancelled',PAID:'Paid',BOOKED:'Booked'})
          .map(([k,label])=><option key={k} value={k}>{tr(label)}</option>)}
      </select>
      <input aria-label={tr("Season")} placeholder={tr("All seasons")} type="number" min="1" max="9999"
        value={params.get('year')||''} onChange={e=>change('year',e.target.value)}/>
        </div>
      </details>
    </form>
    {tr(error) || (!data?tr('Loading…'):<>
      <div className="desk-tools">
        <button disabled={page<=1} onClick={()=>change('page',page-1)}>{tr("← Previous")}</button>
        <span>{page}</span>
        <button disabled={!data.more} onClick={()=>change('page',page+1)}>{tr("Next →")}</button>
        <button disabled={!data.rows.length} onClick={()=>download('bookings-page-'+page,data.rows)}>{tr("↓ CSV · This page")}</button>
      </div>
      <RecordTable caption={t('सर्व बुकिंग','All bookings')} rows={data.rows} rowKey={row=>row.id} pageSize={0}
        columns={[
          {key:'id',label:t('बुकिंग क्र.','Booking no.'),render:row=><button type="button" className="record-link" onClick={()=>open(row.stallId,'bookings',row.season,'?q='+encodeURIComponent(row.id))}>{row.id}</button>},
          {key:'day',label:t('तारीख','Date')},
          {key:'stall',label:t('स्टॉल','Stall'),className:'record-wrap'},
          {key:'season',label:t('हंगाम','Season')},
          {key:'name',label:t('ग्राहक','Customer'),className:'record-wrap'},
          {key:'mobile',label:t('मोबाईल','Mobile')},
          {key:'statue',label:t('मूर्ती क्र.','Idol no.')},
          {key:'value',label:t('एकूण','Total'),className:'record-number',render:row=>formatMoney(row.value)},
          {key:'net',label:t('जमा','Received'),className:'record-number',render:row=>formatMoney(row.net)},
          {key:'due',label:t('बाकी','Due'),className:'record-number',render:row=>formatMoney(row.due)},
          {key:'refunds',label:t('परतावे','Refunds'),className:'record-number',render:row=>formatMoney(row.refunds)},
          {key:'status',label:t('स्थिती','Status'),render:row=><StatusBadge status={row.status}/>},
          {key:'delivery',label:t('वितरण','Delivery'),render:row=><StatusBadge status={row.delivery}/>}
        ]}/>

    </>)}
  </section>;
}

function StaffCount({day,t}) {
  const { tr } = useLanguage();
  const [version,refresh]=useState(0);
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const path='/counts/'+day;
  const {data,error:loadError}=useData(path+'?v='+version);
  async function submit(e) {
    e.preventDefault();
    wait(true);
    try {
      await api.put(path,Object.fromEntries(new FormData(e.currentTarget)));
      refresh(v=>v+1);
      fail('');
    } catch(e){fail(message(e));}
    finally {wait(false);}
  }
  return <section className="dw-panel">
    <h3>{t('आजची रोख जमा','My cash handover')} · {day}</h3>
    {(error||loadError) && <p role="alert">{tr(error||loadError)}</p>}
    {data && <>
      {data.length>0 && <p>{t('सादर केले','Submitted')} · {currency.format(data[0].counted)} · {data[0].notes}</p>}
      <form key={version} className="desk-tools" onSubmit={submit}>
        <input type="number" name="counted" min="0" step=".01" required placeholder="₹" aria-label={tr("Cash")} defaultValue={data[0]?.counted}/>
        <input name="remarks" maxLength={500} placeholder={t('नोंद','Notes')} defaultValue={data[0]?.notes}/>
        <button className="btn btn-primary" disabled={busy}>{t('हिशेब पाठवा','Submit count')}</button>
      </form>
    </>}
  </section>;
}
