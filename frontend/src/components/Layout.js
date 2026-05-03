import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';

const NAV = [
  { label: 'DASHBOARD', path: '/dashboard' },
  { label: 'LIVE AUCTIONS', path: '/auctions' },
  { label: 'MY BIDS', path: '/my-bids' },
  { label: 'LISTINGS', path: '/listings' },
  { label: 'WATCHLIST', path: '/watchlist' },
];

const ADMIN_NAV = [
  { label: 'UNIVERSITY ADMIN', path: '/admin/university', roles: ['university_admin', 'platform_admin'] },
  { label: 'PLATFORM SETTINGS', path: '/admin/platform', roles: ['platform_admin'] },
];

const BOTTOM_NAV = [
  { label: 'SUPPORT', path: '/support' },
];

const BellIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);

const UserIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
);

export default function Layout({ children, title }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(user?.unread_notifications || 0);

  useEffect(() => {
    if (user) setUnread(user.unread_notifications || 0);
  }, [user]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const isActive = (path) => location.pathname === path;

  const sidebarItem = (item) => {
    const active = isActive(item.path);
    return (
      <div
        key={item.label}
        onClick={() => navigate(item.path)}
        style={{
          display: 'flex', alignItems: 'center', gap: '12px',
          padding: '14px 20px', cursor: 'pointer', borderBottom: '1px solid #1a1a1a',
          background: active ? '#f5c842' : 'transparent',
          borderLeft: active ? '3px solid #000' : '3px solid transparent',
          transition: 'background 0.15s',
        }}
        onMouseEnter={e => { if (!active) e.currentTarget.style.background = '#1a1a1a'; }}
        onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent'; }}
      >
        <span style={{
          fontFamily: "'Bebas Neue', sans-serif", fontSize: '17px', letterSpacing: '0.1em',
          color: active ? '#000' : '#ddd',
        }}>
          {item.label}
        </span>
      </div>
    );
  };

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', display: 'flex', flexDirection: 'column' }}>

      {/* Top navbar */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 32px', height: '52px', borderBottom: '1px solid #1a1a1a',
        background: '#0d0d0d', position: 'sticky', top: 0, zIndex: 100,
      }}>
        {/* Logo */}
        <Link to="/" style={{ textDecoration: 'none' }}>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.08em', color: '#fff' }}>
            CAMPUS<span style={{ color: '#ef4444' }}>BID</span>
          </span>
        </Link>

        {/* Nav links */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '28px' }}>
          {[
            { label: 'AUCTIONS', path: '/auctions' },
            { label: 'DASHBOARD', path: '/dashboard' },
            { label: 'CREATE', path: '/create' },
            ...(user?.role !== 'student' ? [{ label: 'ADMIN', path: user?.role === 'platform_admin' ? '/admin/platform' : '/admin/university' }] : []),
          ].map(item => (
            <span
              key={item.label}
              onClick={() => navigate(item.path)}
              style={{
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '14px',
                letterSpacing: '0.12em', cursor: 'pointer',
                color: isActive(item.path) ? '#f5c842' : '#aaa',
                borderBottom: isActive(item.path) ? '2px solid #f5c842' : '2px solid transparent',
                paddingBottom: '2px', transition: 'color 0.15s',
              }}
              onMouseEnter={e => e.target.style.color = '#fff'}
              onMouseLeave={e => e.target.style.color = isActive(item.path) ? '#f5c842' : '#888'}
            >
              {item.label}
            </span>
          ))}
        </div>

        {/* Right icons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{ position: 'relative', cursor: 'pointer', color: '#ccc', display: 'flex', alignItems: 'center' }}
            onClick={() => navigate('/notifications')}
            onMouseEnter={e => e.currentTarget.style.color = '#fff'}
            onMouseLeave={e => e.currentTarget.style.color = '#ccc'}
          >
            <BellIcon size={18} />
            {unread > 0 && (
              <span style={{
                position: 'absolute', top: '-4px', right: '-6px',
                background: '#ef4444', color: '#fff', borderRadius: '50%',
                width: '16px', height: '16px', fontSize: '9px', fontWeight: 700,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: "'Barlow', sans-serif",
              }}>
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </div>
          <div onClick={() => navigate('/profile/me')} style={{ cursor: 'pointer' }}>
            <div style={{
              width: '30px', height: '30px', borderRadius: '50%',
              background: '#1f1f1f', border: '1px solid #333',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#ccc', overflow: 'hidden',
            }}>
              {user?.profile_picture ? (
                <img src={user.profile_picture} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
              ) : user?.display_name ? (
                <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', color: '#f5c842', letterSpacing: '0.04em' }}>
                  {user.display_name.trim().charAt(0).toUpperCase()}
                </span>
              ) : (
                <UserIcon size={14} />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Body */}
      <div style={{ flex: 1, display: 'flex' }}>

        {/* Sidebar */}
        <div style={{ width: '260px', minHeight: 'calc(100vh - 52px)', background: '#0d0d0d', borderRight: '1px solid #1a1a1a', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>

          {/* User card */}
          <div
            onClick={() => user && navigate('/profile/me')}
            style={{ padding: '20px', borderBottom: '1px solid #1a1a1a', cursor: user ? 'pointer' : 'default' }}
          >
            <div style={{
              width: '52px', height: '52px', background: '#1f1f1f', border: '2px solid #2a2a2a',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px', marginBottom: '10px',
              overflow: 'hidden',
            }}>
              {user?.profile_picture ? (
                <img src={user.profile_picture} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : user?.display_name ? (
                <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.04em', color: '#f5c842' }}>
                  {user.display_name.trim().charAt(0).toUpperCase()}
                </span>
              ) : (
                <span style={{ color: '#555' }}><UserIcon size={20} /></span>
              )}
            </div>
            <div
              title={user?.display_name || ''}
              style={{
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '18px', letterSpacing: '0.06em', color: '#fff',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}
            >
              {user?.display_name ? user.display_name.toUpperCase() : 'GUEST'}
            </div>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.18em', color: '#777', marginTop: '4px' }}>
              STUDENT PORTAL
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: user?.verified ? '#f5c842' : '#ef4444', marginTop: '8px' }}>
              {user?.verified ? 'Verified Account' : 'Unverified Account'}
            </div>
            {user?.university_name && (
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888', marginTop: '4px' }}>
                {user.university_name}
              </div>
            )}
          </div>

          {/* New Auction button */}
          <div style={{ padding: '16px' }}>
            <button
              onClick={() => navigate('/create')}
              style={{
                width: '100%',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '16px',
                letterSpacing: '0.12em', color: '#0a0a0a',
                background: 'linear-gradient(180deg, #ffd24d 0%, #f5c842 55%, #d9a823 100%)',
                border: '1px solid #b88a14',
                borderRadius: '6px',
                padding: '11px 12px',
                cursor: 'pointer',
                boxShadow: '0 2px 0 #8a6510, 0 6px 14px rgba(245, 200, 66, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.45)',
                transform: 'translateY(0)',
                transition: 'transform 0.08s ease, box-shadow 0.15s ease, filter 0.15s ease',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 3px 0 #8a6510, 0 10px 20px rgba(245, 200, 66, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.55)';
                e.currentTarget.style.filter = 'brightness(1.04)';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 2px 0 #8a6510, 0 6px 14px rgba(245, 200, 66, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.45)';
                e.currentTarget.style.filter = 'none';
              }}
              onMouseDown={e => {
                e.currentTarget.style.transform = 'translateY(1px)';
                e.currentTarget.style.boxShadow = '0 1px 0 #8a6510, 0 3px 8px rgba(245, 200, 66, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.35)';
              }}
              onMouseUp={e => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 3px 0 #8a6510, 0 10px 20px rgba(245, 200, 66, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.55)';
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0a0a0a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>NEW AUCTION</span>
            </button>
          </div>

          {/* Nav items */}
          <div style={{ flex: 1 }}>
            {NAV.map(sidebarItem)}
            {ADMIN_NAV.some(i => i.roles.includes(user?.role)) && (
              <div style={{ borderTop: '1px solid #1a1a1a', marginTop: '8px' }}>
                {ADMIN_NAV.filter(i => i.roles.includes(user?.role)).map(sidebarItem)}
              </div>
            )}
            {BOTTOM_NAV.map(sidebarItem)}
          </div>

          {/* Sign out */}
          <div
            onClick={handleLogout}
            style={{
              display: 'flex', alignItems: 'center', gap: '12px',
              padding: '14px 20px', cursor: 'pointer', borderTop: '1px solid #1a1a1a',
              color: '#555', transition: 'color 0.15s',
            }}
            onMouseEnter={e => e.currentTarget.style.color = '#ef4444'}
            onMouseLeave={e => e.currentTarget.style.color = '#555'}
          >
            <span style={{ fontSize: '14px' }}>→</span>
            <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '17px', letterSpacing: '0.1em' }}>
              SIGN OUT
            </span>
          </div>
        </div>

        {/* Main content */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {children}
        </div>
      </div>

      {/* Footer */}
      <div style={{ borderTop: '1px solid #1a1a1a', padding: '14px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#0d0d0d' }}>
        <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', letterSpacing: '0.08em', color: '#f5c842' }}>CAMPUSBID</span>
        <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.1em', color: '#333' }}>
          ©2024 CAMPUSBID. RADICAL TRANSPARENCY IN STUDENT COMMERCE.
        </span>
        <div style={{ display: 'flex', gap: '20px' }}>
          {['TERMS', 'PRIVACY', 'UNIVERSITY GUIDELINES', 'API'].map(l => (
            <span key={l} style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.1em', color: '#444', cursor: 'pointer' }}>{l}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
