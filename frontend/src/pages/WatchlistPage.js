import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import api from '../lib/api';

const FORMAT_LABEL = {
  forward: 'FORWARD',
  reverse: 'REVERSE',
  sealed_bid: 'SEALED',
  dutch: 'DUTCH',
};

const ACTIVE_STATUSES = ['OPEN', 'EXTENDED'];

function formatTimer(targetIso, now) {
  if (!targetIso) return null;
  const diff = new Date(targetIso).getTime() - now;
  if (diff <= 0) return 'ENDED';
  const total = Math.floor(diff / 1000);
  const days = Math.floor(total / 86400);
  if (days >= 1) return `${days}D ${String(Math.floor((total % 86400) / 3600)).padStart(2, '0')}H`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatRupees(amount, { decimals = 2 } = {}) {
  if (amount == null || isNaN(Number(amount))) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

// ── Card ──
function WatchedCard({ auction, now, onView, onRemove, removing }) {
  const cover = (auction.photos && auction.photos[0]) || null;
  const live = ACTIVE_STATUSES.includes(auction.status);
  const ended = !live && auction.end_time && new Date(auction.end_time).getTime() <= now;
  const closeTimer = live && auction.end_time ? formatTimer(auction.end_time, now) : null;
  const startsInFuture = auction.status === 'PUBLISHED' && auction.start_time && new Date(auction.start_time).getTime() > now;
  const startTimer = startsInFuture ? formatTimer(auction.start_time, now) : null;

  return (
    <div
      style={{
        background: '#0d0d0d', border: '1px solid #1a1a1a',
        position: 'relative', overflow: 'hidden',
        display: 'flex', flexDirection: 'column',
      }}
    >
      {/* Remove button */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onRemove(auction); }}
        disabled={removing}
        title="Remove from watchlist"
        style={{
          position: 'absolute', top: '8px', right: '8px', zIndex: 2,
          width: '28px', height: '28px',
          background: 'rgba(0,0,0,0.7)', border: '1px solid #2a2a2a',
          color: '#888', cursor: removing ? 'wait' : 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '14px',
        }}
        onMouseEnter={(e) => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.borderColor = '#ef4444'; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = '#888'; e.currentTarget.style.borderColor = '#2a2a2a'; }}
      >
        ×
      </button>

      <button
        type="button" onClick={() => onView(auction)}
        style={{
          background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
          textAlign: 'left', display: 'block', width: '100%',
        }}
      >
        {/* Cover */}
        <div style={{ aspectRatio: '4 / 3', background: '#0a0a0a', borderBottom: '1px solid #1a1a1a', position: 'relative' }}>
          {cover ? (
            <img src={cover} alt={auction.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          ) : (
            <div style={{
              width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', color: '#222', textAlign: 'center', padding: '12px',
            }}>
              {(auction.title || '').slice(0, 40)}
            </div>
          )}
          {(closeTimer || startTimer || ended) && (
            <span style={{
              position: 'absolute', top: '8px', left: '8px',
              background: 'rgba(0,0,0,0.78)', border: '1px solid #2a2a2a',
              fontFamily: "'Bebas Neue', sans-serif", fontSize: '13px', color: ended ? '#666' : '#f5c842',
              padding: '4px 10px', letterSpacing: '0.06em',
            }}>
              {ended ? 'ENDED' : (closeTimer || startTimer)}
            </span>
          )}
        </div>

        {/* Body */}
        <div style={{ padding: '14px 16px' }}>
          <div style={{
            fontFamily: "'Bebas Neue', sans-serif", fontSize: '17px', color: '#fff', letterSpacing: '0.03em',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginBottom: '4px',
          }}>
            {auction.title}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '8px' }}>
            <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', color: '#f5c842' }}>
              {formatRupees(auction.current_price ?? auction.starting_price, { decimals: 0 })}
            </span>
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#666' }}>
              · {auction.bid_count != null ? auction.bid_count : 0} BIDS
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em',
              color: '#888', border: '1px solid #2a2a2a', padding: '2px 8px',
            }}>
              {FORMAT_LABEL[auction.auction_type] || (auction.auction_type || '').toUpperCase()}
            </span>
            <span style={{
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em',
              color: live ? '#22c55e' : ended ? '#666' : '#888',
            }}>
              {auction.status}
            </span>
          </div>
        </div>
      </button>
    </div>
  );
}

// ── Main ──
export default function WatchlistPage() {
  const navigate = useNavigate();
  const [auctions, setAuctions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [filter, setFilter] = useState('all');
  const [removing, setRemoving] = useState(null);
  const [toast, setToast] = useState('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(''), 3000);
  }, []);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await api.get('/watchlist');
      setAuctions(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load watchlist.');
      setAuctions([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Refresh prices/timers periodically when there are live auctions.
  useEffect(() => {
    const hasLive = auctions.some((a) => ACTIVE_STATUSES.includes(a.status));
    if (!hasLive) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      load({ silent: true });
    }, 8000);
    return () => clearInterval(id);
  }, [auctions, load]);

  const filtered = useMemo(() => {
    if (filter === 'live') return auctions.filter((a) => ACTIVE_STATUSES.includes(a.status));
    if (filter === 'upcoming') return auctions.filter((a) => a.status === 'PUBLISHED');
    if (filter === 'ended') return auctions.filter((a) => ['AWARDED', 'FAILED', 'CANCELLED', 'ARCHIVED'].includes(a.status));
    return auctions;
  }, [auctions, filter]);

  const counts = useMemo(() => ({
    all: auctions.length,
    live: auctions.filter((a) => ACTIVE_STATUSES.includes(a.status)).length,
    upcoming: auctions.filter((a) => a.status === 'PUBLISHED').length,
    ended: auctions.filter((a) => ['AWARDED', 'FAILED', 'CANCELLED', 'ARCHIVED'].includes(a.status)).length,
  }), [auctions]);

  const tabs = [
    { id: 'all', label: 'ALL', count: counts.all },
    { id: 'live', label: 'LIVE', count: counts.live },
    { id: 'upcoming', label: 'UPCOMING', count: counts.upcoming },
    { id: 'ended', label: 'ENDED', count: counts.ended },
  ];

  const handleRemove = async (auction) => {
    setRemoving(auction.id);
    // Optimistic
    setAuctions((prev) => prev.filter((a) => a.id !== auction.id));
    try {
      await api.delete(`/auctions/${auction.id}/watch`);
      showToast('Removed from watchlist.');
    } catch (err) {
      // Roll back
      setAuctions((prev) => [...prev, auction]);
      showToast(err.response?.data?.detail || 'Failed to remove.');
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Layout title="Watchlist">
      <div style={{ padding: '32px 40px', maxWidth: '1280px' }}>
        {/* Header */}
        <div style={{ marginBottom: '24px' }}>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
            SAVED FOR LATER
          </div>
          <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '36px', letterSpacing: '0.04em', color: '#fff', margin: '4px 0 0' }}>
            YOUR WATCHLIST
          </h1>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginTop: '4px' }}>
            Auctions you\u2019re tracking. We\u2019ll notify you when they open or close.
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '24px', borderBottom: '1px solid #1a1a1a', marginBottom: '20px' }}>
          {tabs.map((t) => (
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
            Loading watchlist...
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
              {filter === 'all' ? 'Nothing on your watchlist yet' : `No ${filter} watched auctions`}
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginBottom: '20px' }}>
              {filter === 'all'
                ? 'Tap "ADD TO WATCHLIST" on any auction page to start tracking it.'
                : 'Switch tabs or browse auctions to add more.'}
            </div>
            <button
              onClick={() => navigate('/auctions')}
              style={{
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', letterSpacing: '0.1em',
                color: '#000', background: '#f5c842', border: 'none', padding: '12px 22px', cursor: 'pointer',
              }}
            >
              BROWSE AUCTIONS
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '14px' }}>
            {filtered.map((a) => (
              <WatchedCard
                key={a.id}
                auction={a}
                now={now}
                removing={removing === a.id}
                onView={(x) => navigate(`/auctions/${x.id}`)}
                onRemove={handleRemove}
              />
            ))}
          </div>
        )}
      </div>

      {toast && (
        <div style={{
          position: 'fixed', bottom: '32px', right: '32px', zIndex: 200,
          background: '#f5c842', color: '#000', padding: '12px 18px',
          fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', letterSpacing: '0.08em',
          boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
        }}>
          {toast}
        </div>
      )}
    </Layout>
  );
}
