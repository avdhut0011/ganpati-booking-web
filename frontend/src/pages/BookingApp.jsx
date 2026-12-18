import { useLanguage, LanguageToggle } from "../i18n/LanguageContext";
import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import NewBookingForm from '../components/booking/NewBookingForm';
import MarkPaidTab from '../components/booking/MarkPaidTab';
import CancelTab from '../components/booking/CancelTab';
import AllBookingsTab from '../components/booking/AllBookingsTab';
import { getAllBookings } from '../api/bookingApi';
import LoadingSpinner from '../components/shared/LoadingSpinner';
import './counter.css';
import { useAuth } from '../context/AuthContext';

const BookingApp = () => {
  const { tr } = useLanguage();
  const { adminUser, activeStall, ownersList, logout } = useAuth();
  const [activeTab, setActiveTab] = useState(() => ({payment:2,cancel:3,search:4}[window.location.hash.slice(1)] || 1));
  const [stats, setStats] = useState({ active: 0, paid: 0, pending: 0 });
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);

  const isSuperadmin = adminUser?.role === 'superadmin';
  const loggedInDisplayName = adminUser?.display_name || adminUser?.displayName || adminUser?.username || '';
  const activeOwner = isSuperadmin ? (ownersList[0] || '') : loggedInDisplayName;

  const fetchBookings = useCallback(async () => {
    try {

      const data = await getAllBookings();
      const list = Array.isArray(data) ? data : [];
      setBookings(list);
      
      const activeCount = list.filter(b => b.bookingStatus === 'BOOKED' || b.bookingStatus === 'PAID').length;
      const paidCount = list.filter(b => b.bookingStatus === 'PAID').length;
      const pendingBal = list
        .filter(b => b.bookingStatus === 'BOOKED')
        .reduce((acc, b) => acc + (parseFloat(b.balanceAmount) || 0), 0);
        
      setStats({ active: activeCount, paid: paidCount, pending: pendingBal });
    } catch (e) {
      console.error("Fetch bookings error:", e);
      setBookings([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  return (
    <div className="app-container counter-page">
      {/* TOP NAVIGATION BAR */}
      <header className="top-bar">
        <div className="top-bar-festive">
          <i className="fa-solid fa-om" style={{ color: 'var(--primary)', fontSize: '18px' }}></i>
          <span>{tr("॥ श्री गणेशाय नमः ॥")}</span>
        </div>
        <div className="top-bar-actions">
          <LanguageToggle/>
          <div className="user-badge-pill">
            <i className="fa-solid fa-user-circle" style={{ color: 'var(--primary)' }}></i>
            <span>{loggedInDisplayName || tr('व्यवस्थापक')}</span>
          </div>
          <Link to="/admin/dashboard" className="nav-link-btn primary">
            <i className="fa-solid fa-chart-pie"></i>
            <span>{tr("मुख्यपृष्ठ")}</span>
          </Link>
          <button 
            type="button" 
            onClick={logout} 
            className="nav-link-btn"
            style={{ color: 'var(--danger)', borderColor: 'rgba(225, 29, 72, 0.2)' }}
            title={tr("लॉगआउट")}
          >
            <i className="fa-solid fa-arrow-right-from-bracket"></i>
            <span>{tr("बाहेर पडा")}</span>
          </button>
        </div>
      </header>

      <header className="counter-heading">
        <div>
          <h1>{activeStall?.stallName || tr('गणपती बुकिंग')}</h1>
          <p>{activeStall?.stallNumber}{tr(" · हंगाम ")}{adminUser?.season}</p>
        </div>
        <span className="counter-label">{tr("बुकिंग काउंटर")}</span>
      </header>

      {/* SEGMENTED NAVIGATION TABS */}
      <nav className="tabs-container" aria-label={tr("बुकिंगचे काम")}>
        <button 
          type="button"
          className={`tab-btn ${activeTab === 1 ? 'active' : ''}`} 
          aria-pressed={activeTab === 1}
          onClick={() => setActiveTab(1)}
        >
          <i className="fa-solid fa-calendar-plus"></i>
          <span>{tr("नवीन बुकिंग")}</span>
        </button>
        <button 
          type="button"
          className={`tab-btn ${activeTab === 2 ? 'active' : ''}`} 
          aria-pressed={activeTab === 2}
          onClick={() => setActiveTab(2)}
        >
          <i className="fa-solid fa-hand-holding-dollar"></i>
          <span>{tr("बाकी जमा")}</span>
        </button>
        <button 
          type="button"
          className={`tab-btn ${activeTab === 3 ? 'active' : ''}`} 
          aria-pressed={activeTab === 3}
          onClick={() => setActiveTab(3)}
        >
          <i className="fa-solid fa-rectangle-xmark"></i>
          <span>{tr(adminUser?.role === 'owner' ? 'रद्द विनंती' : 'बुकिंग रद्द / परतावा')}</span>
        </button>
        <button 
          type="button"
          className={`tab-btn ${activeTab === 4 ? 'active' : ''}`} 
          aria-pressed={activeTab === 4}
          onClick={() => setActiveTab(4)}
        >
          <i className="fa-solid fa-table-list"></i>
          <span>{tr("बुकिंग शोधा")}</span>
        </button>
      </nav>

      {/* TAB CONTENT */}
      {loading ? (
        <div style={{ padding: '60px 20px', textAlign: 'center' }}>
          <LoadingSpinner text={tr("माहिती लोड होत आहे...")} />
        </div>
      ) : (
        <main>
          {activeTab === 1 && adminUser?.season !== adminUser?.activeYear && (
            <div className="card">{tr("हा जुना हंगाम आहे. नवीन बुकिंगसाठी डॅशबोर्डवर सक्रिय हंगाम निवडा.")}</div>
          )}
          {activeTab === 1 && adminUser?.season === adminUser?.activeYear && (
            <NewBookingForm 
              onRefresh={fetchBookings} 
              bookings={bookings} 
              activeOwner={activeOwner} 
              ownersList={isSuperadmin ? ownersList : [activeOwner]}
              activeStall={activeStall} 
            />
          )}
          {activeTab === 2 && (
            <MarkPaidTab 
              onRefresh={fetchBookings} 
              activeOwner={activeOwner} 
              ownersList={isSuperadmin ? ownersList : [activeOwner]}
              activeStall={activeStall} 
            />
          )}
          {activeTab === 3 && (
            <CancelTab 
              onRefresh={fetchBookings} 
              activeOwner={activeOwner} 
              ownersList={isSuperadmin ? ownersList : [activeOwner]}
            />
          )}
          {activeTab === 4 && (
            <>
            <div className="counter-summary">
              <span>{tr("एकूण बुकिंग ")}<b>{stats.active}</b></span>
              <span>{tr("पूर्ण जमा ")}<b>{stats.paid}</b></span>
              <span>{tr("बाकी ")}<b>₹ {stats.pending.toLocaleString('en-IN')}</b></span>
            </div>
            <AllBookingsTab 
              bookings={bookings} 
              onRefresh={fetchBookings} 
              ownersList={ownersList} 
              activeStall={activeStall} 
            />
            </>
          )}
        </main>
      )}

      {/* DEVELOPER BRAND FOOTER */}
      <footer style={{
        marginTop: '40px',
        padding: '16px 20px',
        background: 'var(--surface-glass)',
        backdropFilter: 'blur(10px)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
        textAlign: 'center',
        color: 'var(--text-muted)',
        fontSize: '12.5px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        flexWrap: 'wrap'
      }}>
        <i className="fa-solid fa-code" style={{ color: 'var(--primary)' }}></i>
        <span>Developed with dedication by <strong>Avadhut Jagtap</strong> • 📞 8390397800 • ✉️ avadhutjagtap1341@gmail.com</span>
      </footer>
    </div>
  );
};

export default BookingApp;
