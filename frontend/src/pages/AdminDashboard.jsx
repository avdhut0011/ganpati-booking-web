import { useLanguage, LanguageToggle } from "../i18n/LanguageContext";
import React, { useState, useEffect } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getStalls } from '../api/adminApi';
import Operations, { SeasonSelect } from '../components/admin/Operations';
import StatsPanel from '../components/admin/StatsPanel';
import BookingManager from '../components/admin/BookingManager';
import OwnerManager from '../components/admin/OwnerManager';
import StallManager from '../components/admin/StallManager';
import StallOwnerSettings from '../components/admin/StallOwnerSettings';
import ExportPanel from '../components/admin/ExportPanel';
import AIBusinessPanel from '../components/admin/AIBusinessPanel';
import { Overview, Directory, Closing, Activity, Explorer } from '../components/admin/Overview';
import './dashboard.css';

const root = '/admin/dashboard';
const roles = {superadmin:'Super Admin', stall_admin:'Stall Admin', owner:'Staff'};

export default function AdminDashboard() {
  const { tr, t } = useLanguage();
  const { adminUser:user, activeStall, switchStall, logout } = useAuth();
  const { page = 'home' } = useParams();
  const navigate = useNavigate();
  const [drawer, setDrawer] = useState(false);
  const [stalls, setStalls] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const platform = user.role === 'superadmin';
  const manager = user.role !== 'owner';
  const links = {
    home: ['house', t('मुख्यपृष्ठ', 'Home')],
    stalls: ['store', t('स्टॉल', 'Stalls')],
    users: ['users', t('वापरकर्ते', 'Users')],
    search: ['magnifying-glass', t('सर्व बुकिंग', 'All bookings')],
    detail: ['chart-line', t('स्टॉल आढावा', 'Stall overview')],
    bookings: ['table-list', t('बुकिंग', 'Bookings')],
    outstanding: ['clock', t('बाकी रक्कम', 'Outstanding')],
    inventory: ['boxes-stacked', t('मूर्ती साठा', 'Inventory')],
    handover: ['truck', t('वितरण', 'Delivery')],
    team: ['user-group', t('टीम', 'Team')],
    closing: ['calculator', t('दैनिक हिशेब', 'Daily closing')],
    reports: ['chart-pie', t('अहवाल', 'Reports')],
    history: ['clock-rotate-left', t('बुकिंग इतिहास', 'Booking activity')],
    activity: ['list-check', t('प्रशासन नोंदी', 'Admin activity')],
    ai: ['wand-magic-sparkles', t('AI विश्लेषण', 'AI insights')],
    setup: ['calendar', t('हंगाम', 'Season')],
    backup: ['database', t('बॅकअप', 'Backup')],
    settings: ['gear', manager ? t('सेटिंग्ज व प्रोफाइल', 'Settings & profile') : t('माझे प्रोफाइल', 'My profile')]
  };
  const primary = platform ? ['home','stalls','users','search']
    : manager ? ['home','bookings','handover','inventory','team','closing']
    : ['home','bookings','handover','outstanding'];
  const groups = platform ? [
    [t('स्टॉलचे काम','Stall operations'), ['detail','bookings','outstanding','inventory','handover','team','closing','reports']],
    [t('अधिक','More'), ['ai','history','activity','setup','backup','settings']]
  ] : manager ? [
    [t('अधिक','More'), ['outstanding','reports','history','ai','setup','settings']]
  ] : [[t('अधिक','More'), ['settings']]];
  const allowed = [...primary, ...groups.flatMap(([, keys]) => keys)];
  const entry = allowed.includes(page) && links[page];
  const global = platform && ['home','stalls','users','backup','activity','search'].includes(page);

  useEffect(()=>{
    setDrawer(false);
    if (!platform) return;
    let current = true;
    getStalls().then(data=>{ if(current) setStalls(data); })
      .catch(()=>{ if(current) setError('Cannot load stalls'); });
    return ()=>{ current=false; };
  },[page,platform]);
  async function open(id, target='detail', season, query='') {
    if(busy) return;
    setBusy(true);
    setError('');
    try {
      if(Number(id)!==activeStall.id || (season && season!==user.season)) await switchStall(id,season);
      navigate(root+'/'+target+query);
    } catch { setError(t('स्टॉल बदलता आला नाही','Unable to switch stalls')); }
    finally { setBusy(false); }
  }
  if(!entry) return <Navigate replace to={root}/>;
  const navLink = key => (
    <Link key={key} aria-current={key===page?'page':undefined} to={root+'/'+key} onClick={()=>setDrawer(false)}>
      <i className={'fa-solid fa-'+links[key][0]} aria-hidden="true"/>{links[key][1]}
    </Link>
  );
  const overviewProps = {open,stalls,t,platform,manager,user};
  return <div className="desk">
    {drawer && <button className="desk-shade" aria-label={tr("Close")} onClick={()=>setDrawer(false)}/>}
    <aside className={drawer?'desk-side show':'desk-side'}>
      <header><i className="fa-solid fa-om"/>{tr(" गणपती ")}<small>{tr(roles[user.role])}</small></header>
      <nav aria-label={t('मुख्य मेनू','Main menu')}>
        {primary.map(navLink)}
        {groups.map(([title,keys]) => <details key={title+'-'+page} open={keys.includes(page)}>
          <summary>{title}</summary>
          {keys.map(navLink)}
        </details>)}
      </nav>
      <footer>{user.displayName || user.username}
        <button onClick={()=>{logout();navigate('/login',{replace:true});}}>{t('लॉगआउट','Sign out')} ↗</button>
      </footer>
    </aside>
    <main className="desk-main" aria-busy={busy}>
      <header className="desk-head">
        <button className="desk-menu" aria-label={tr("Menu")} onClick={()=>setDrawer(true)}>☰</button>
        <div><small>{global?t('संपूर्ण व्यवसाय','Business'):activeStall.stallName}</small>
          <h1>{entry[1]}</h1></div>
        <LanguageToggle className="desk-lang"/>
        {!global && !['home','detail'].includes(page) && <Link className="btn btn-primary" to="/">+ {t('नवीन बुकिंग','New booking')}</Link>}
      </header>
      {error && <p role="alert">{tr(error)}</p>}
      {busy ? <p role="status">{tr("Loading…")}</p> : <div key={page+'-'+activeStall.id+'-'+user.season+'-'+user.activeYear}>
        {!global && <div className="desk-tools">
          {platform && <label className="desk-scope-label">{t('निवडलेला स्टॉल','Selected stall')}<select aria-label={tr("Stall")} value={activeStall.id} onChange={e=>open(e.target.value,page)}>
            {stalls.map(s=><option key={s.id} value={s.id}>{s.stallName} · {s.stallCode}</option>)}
          </select></label>}
          {!['team','settings','setup'].includes(page) && <SeasonSelect/>}
        </div>}
        {['home','detail'].includes(page) && <Overview {...overviewProps} global={global}/>}
        {page==='search' && <Explorer {...overviewProps}/>}
        {page==='activity' && <Activity/>}
        {page==='users' && <Directory stalls={stalls} open={open} t={t}/>}
        {page==='stalls' && <StallManager openStall={open} openTeam={id=>open(id,'team')} onChanged={setStalls}/>}
        {page==='team' && <OwnerManager stalls={stalls}/>}
        {['bookings','outstanding'].includes(page) && <BookingManager outstanding={page==='outstanding'}/>}
        {['inventory','handover','history','setup','backup'].includes(page) && <Operations stalls={stalls} tab={page}/>}
        {page==='closing' && <Closing platform={platform} t={t}/>}
        {page==='reports' && <><StatsPanel/><ExportPanel/></>}
        {page==='settings' && <StallOwnerSettings/>}
        {page==='ai' && <AIBusinessPanel/>}
      </div>}
    </main>
  </div>;
}
