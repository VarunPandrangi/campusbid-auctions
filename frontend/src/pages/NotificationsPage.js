import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';

// ── helpers ──
function relativeTime(iso, now = Date.now()) {
  if (!iso) return '';
  const diff = now - new Date(iso).getTime();
  if (diff < 0) return 'just now';
  const s = Math.floor(diff / 1000);
  if (s < 60) return s <= 5 ? 'just now' : `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

// ── small atoms ──
function PrimaryButton({ children, disabled, onClick, style }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '13px', letterSpacing: '0.12em',
        color: '#000', background: disabled ? '#555' : '#f5c842',
        border: 'none', padding: '10px 18px', cursor: disabled ? 'not-allowed' : 'pointer',
        ...(style || {}),
      }}
    >
      {children}
    </button>
  );
}

function SecondaryButton({ children, disabled, onClick }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '13px', letterSpacing: '0.12em',
        color: '#fff', background: 'transparent', border: '1px solid #2a2a2a',
        padding: '10px 18px', cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {children}
    </button>
  );
}

function NotificationRow({ item, now, onClick, onMarkRead }) {
  const isHigh = item.priority === 'high';
  const unread = !item.read;
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '4px 1fr auto',
        gap: '16px', alignItems: 'flex-start',
        padding: '14px 18px',
        background: unread ? 'rgba(245,200,66,0.04)' : '#0d0d0d',
        border: '1px solid #1a1a1a',
        borderLeftWidth: '3px',
        borderLeftColor: unread ? (isHigh ? '#ef4444' : '#f5c842') : '#1a1a1a',
        marginBottom: '8px',
        cursor: 'pointer',
        transition: 'background 0.15s',
      }}
      onClick={onClick}
      onMouseEnter={(e) => { e.currentTarget.style.background = unread ? 'rgba(245,200,66,0.08)' : '#111'; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = unread ? 'rgba(245,200,66,0.04)' : '#0d0d0d'; }}
    >
      <div />
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
          <span style={{
            fontFamily: "'Bebas Neue', sans-serif", fontSize: '15px', letterSpacing: '0.04em',
            color: unread ? '#fff' : '#999',
          }}>
            {item.title}
          </span>
          {isHigh && (
            <span style={{
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px',
              letterSpacing: '0.18em', color: '#ef4444',
              background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', padding: '2px 8px',
            }}>
              HIGH PRIORITY
            </span>
          )}
        </div>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: unread ? '#bbb' : '#666', lineHeight: 1.5 }}>
          {item.message}
        </div>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#555', marginTop: '6px' }}>
          {relativeTime(item.created_at, now)}
          {item.auction_id && <> · click to view auction</>}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {unread && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onMarkRead(item.id); }}
            style={{
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
              letterSpacing: '0.18em', color: '#888', background: 'transparent',
              border: '1px solid #2a2a2a', padding: '5px 10px', cursor: 'pointer',
            }}
            title="Mark as read"
          >
            MARK READ
          </button>
        )}
      </div>
    </div>
  );
}

// ── Main ──
export default function NotificationsPage() {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await api.get('/notifications');
      setItems(Array.isArray(data?.items) ? data.items : []);
      setUnread(data?.unread || 0);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load notifications.');
      setItems([]);
      setUnread(0);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Light polling for new notifications.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      load({ silent: true });
    }, 15000);
    return () => clearInterval(id);
  }, [load]);

  const filtered = useMemo(() => {
    if (filter === 'unread') return items.filter((n) => !n.read);
    if (filter === 'high') return items.filter((n) => n.priority === 'high');
    return items;
  }, [items, filter]);

  const counts = useMemo(() => ({
    all: items.length,
    unread,
    high: items.filter((n) => n.priority === 'high').length,
  }), [items, unread]);

  const filters = [
    { id: 'all', label: 'ALL', count: counts.all },
    { id: 'unread', label: 'UNREAD', count: counts.unread },
    { id: 'high', label: 'HIGH PRIORITY', count: counts.high },
  ];

  const handleClick = async (item) => {
    if (!item.read) {
      // Optimistic local update
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
      setUnread((u) => Math.max(0, u - 1));
      api.post(`/notifications/${item.id}/read`).catch(() => {
        // Roll back on failure
        setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: false } : n)));
        setUnread((u) => u + 1);
      }).finally(() => refresh?.());
    }
    if (item.auction_id) navigate(`/auctions/${item.auction_id}`);
  };

  const handleMarkRead = async (id) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    setUnread((u) => Math.max(0, u - 1));
    try {
      await api.post(`/notifications/${id}/read`);
      refresh?.();
    } catch {
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: false } : n)));
      setUnread((u) => u + 1);
    }
  };

  const handleMarkAll = async () => {
    if (unread === 0) return;
    setBusy(true);
    try {
      await api.post('/notifications/read-all');
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnread(0);
      refresh?.();
    } catch {
      // ignore — keep state, user can retry
    } finally {
      setBusy(false);
    }
  };

  return (
    <Layout title="Notifications">
      <div style={{ padding: '32px 40px', maxWidth: '900px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
              ACTIVITY FEED
            </div>
            <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '36px', letterSpacing: '0.04em', color: '#fff', margin: '4px 0 0' }}>
              NOTIFICATIONS
            </h1>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginTop: '4px' }}>
              {unread > 0 ? `${unread} unread` : 'You\u2019re all caught up.'}
            </div>
          </div>
          {unread > 0 && (
            <SecondaryButton onClick={handleMarkAll} disabled={busy}>
              {busy ? 'MARKING...' : 'MARK ALL AS READ'}
            </SecondaryButton>
          )}
        </div>

        {/* Filters */}
        <div style={{ display: 'flex', gap: '24px', borderBottom: '1px solid #1a1a1a', marginBottom: '20px' }}>
          {filters.map((t) => (
            <button
              key={t.id} onClick={() => setFilter(t.id)}
              style={{
                background: 'transparent', border: 'none',
                padding: '12px 0', cursor: 'pointer',
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.18em',
                color: filter === t.id ? '#f5c842' : '#666',
                borderBottom: filter === t.id ? '2px solid #f5c842' : '2px solid transparent',
                marginBottom: '-1px',
              }}
            >
              {t.label} {t.count > 0 && <span style={{ color: filter === t.id ? '#f5c842' : '#444' }}>({t.count})</span>}
            </button>
          ))}
        </div>

        {/* Body */}
        {loading ? (
          <div style={{ padding: '40px 0', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
            Loading...
          </div>
        ) : pageError ? (
          <div style={{
            background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
            padding: '12px 14px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444',
          }}>
            {pageError}
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', border: '1px dashed #1f1f1f' }}>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: '#1f1f1f', marginBottom: '6px' }}>
              {filter === 'unread' ? 'No unread notifications' : filter === 'high' ? 'No high-priority notifications' : 'No notifications yet'}
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginBottom: '20px' }}>
              {filter === 'all'
                ? 'Activity from your bids, listings, and watchlist will appear here.'
                : 'Switch filters to see other notifications.'}
            </div>
            {filter === 'all' && (
              <PrimaryButton onClick={() => navigate('/auctions')}>BROWSE AUCTIONS</PrimaryButton>
            )}
          </div>
        ) : (
          <div>
            {filtered.map((item) => (
              <NotificationRow
                key={item.id}
                item={item}
                now={now}
                onClick={() => handleClick(item)}
                onMarkRead={handleMarkRead}
              />
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
