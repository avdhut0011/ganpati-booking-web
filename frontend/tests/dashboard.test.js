import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {StaticRouter} from 'react-router-dom/server.js';
import {Routes,Route} from 'react-router-dom';

test('dashboard routes render only the pages assigned to each role',async ()=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true}});
  try {
    globalThis.localStorage={getItem:()=> 'en'};
    globalThis.window={location:{search:'',hash:''}};
    const {AuthContext}=await server.ssrLoadModule('/src/context/AuthContext.jsx');
    const {default:Dashboard}=await server.ssrLoadModule('/src/pages/AdminDashboard.jsx');
    const {translate}=await server.ssrLoadModule('/src/i18n/LanguageContext.jsx');
    const {default:NewBookingForm}=await server.ssrLoadModule('/src/components/booking/NewBookingForm.jsx');
    const {default:Login}=await server.ssrLoadModule('/src/pages/OwnerAuth.jsx');
    const {default:BookingRecords, BookingDetails}=await server.ssrLoadModule('/src/components/booking/BookingRecords.jsx');
    const create=React.createElement;
    assert.equal(translate('बुकिंग ABC अपडेट झाले!', 'en'), 'Booking ABC updated!');
    assert.equal(translate('₹350.00 जमा झाले. बाकी ₹650.00', 'en'), '₹350.00 received. Outstanding ₹650.00');
    assert.equal(translate('BOOKED', 'mr'), 'बुकिंग चालू');
    assert.equal(translate('Unknown customer name', 'mr'), 'Unknown customer name');
    const activeStall={id:1,stallName:'North'};
    const platform=['stalls','users','search','backup','activity','detail'];
    const managers=['reports','closing','inventory','history','setup','team','ai'];
    const all=['home','settings','handover','bookings','outstanding'];
    for(const locale of ['en','mr']) {
      globalThis.localStorage={getItem:()=>locale};
      const sample={bookingId:'GB-2026-0001',bookingDate:'10/08/2026',customerName:'Ananya Patil',
        mobileNumber:'9999988888',statueNumber:'M-012',totalAmount:1200,advanceAmount:500,balanceAmount:700,
        bookingStatus:'BOOKED',fulfillment:'PENDING',bookedByOwner:'Demo User',paymentMode:'CASH',
        transactions:[{id:1,kind:'ADVANCE',mode:'CASH',amountPaise:50000,collector:'Demo User',timestamp:'2026-08-10T10:00:00+05:30',reason:'Advance note'}]};
      const records=Array.from({length:25},(_,index)=>({...sample,bookingId:'GB-2026-'+String(index+1).padStart(4,'0')}));
      const tableHtml=renderToString(create(BookingRecords,{rows:records,stall:activeStall}));
      assert.ok(tableHtml.includes(locale==='en'?'Booking no.':'बुकिंग क्र.'));
      assert.ok(tableHtml.includes('GB-2026-0020') && !tableHtml.includes('GB-2026-0021'));
      assert.ok(tableHtml.includes('Ananya Patil') && tableHtml.includes('9999988888'));
      assert.ok(!tableHtml.includes('Advance note'));
      const detailHtml=renderToString(create(BookingDetails,{booking:sample,stall:activeStall}));
      assert.ok(detailHtml.includes(locale==='en'?'Payment history':'पेमेंट इतिहास'));
      assert.ok(detailHtml.includes('Advance note') && detailHtml.includes('Demo User'));
      const formHtml=renderToString(create(NewBookingForm,{bookings:[],activeOwner:'Demo User',ownersList:['Demo User'],activeStall}));
      assert.ok(formHtml.includes(locale==='en'?'Customer name':'ग्राहकाचे नाव'));
      assert.ok(formHtml.includes(locale==='en'?'Payment method':'पेमेंट पद्धत'));
      assert.ok(formHtml.includes(locale==='en'?'Save booking and create receipt':'बुकिंग जतन करा व पावती तयार करा'));
      const loginHtml=renderToString(create(AuthContext.Provider,{value:{activeStall}},
        create(StaticRouter,{location:'/login'},create(Login))));
      assert.ok(loginHtml.includes(locale==='en'?'Username *':'लॉगिन युझरनेम *'));
      assert.ok(loginHtml.includes('North'));
    for(const role of ['superadmin','stall_admin','owner']){
      const adminUser={role,stall:activeStall,season:2026,activeYear:2026,username:'test'};
      const value={adminUser,activeStall,ownersList:[]};
      for(const page of [...platform,...managers,...all]){
        const allowed=role==='superadmin'||all.includes(page)||(role==='stall_admin'&&managers.includes(page));
        if(!allowed) continue;
        const html=renderToString(create(AuthContext.Provider,{value},
          create(StaticRouter,{location:'/admin/dashboard/'+page},
            create(Routes,null,create(Route,{path:'/admin/dashboard/:page',element:create(Dashboard)})))));
        assert.ok(html.includes('desk-main'),role+' '+page);
        if(page==='home') {
          assert.ok(!html.includes('<details open'),role+' home should have collapsed menu groups');
          assert.ok(html.includes('aria-current="page"'));
          assert.ok(html.includes(locale==='en'?'Home':'मुख्यपृष्ठ'));
          assert.ok(html.includes(locale==='en'?'Loading…':'लोड होत आहे…'));
        }
        assert.equal(html.includes('href="/admin/dashboard/stalls"'),role==='superadmin');
        assert.equal(html.includes('href="/admin/dashboard/closing"'),role!=='owner');
      }
    }
    }
  } finally {
    delete globalThis.window;
    delete globalThis.localStorage;
    await server.close();
  }
});
