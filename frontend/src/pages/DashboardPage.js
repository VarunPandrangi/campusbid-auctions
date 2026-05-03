import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';

const FORMAT_LABEL = {
  forward: 'FORWARD',
  reverse: 'REVERSE',
  sealed_bid: 'SEALED',
  dutch: 'DUTCH',
};

const ACTIVE_STATUSES = ['OPEN', 'EXTENDED'];

// ── helpers ──
function formatRupees(amount, { decimals = 2 } = {}) {
  if (amount == null || isNaN(Number(amount))) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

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
function SectionHeader({ label, action, onAction }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <div style={{ width: '12px', height: '3px', background: '#f5c842' }} />
        <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
          {label}
        </span>
      </div>
      {action && (
        <button
          type="button" onClick={onAction}
          style={{
            background: 'transparent', border: 'none', padding: 0,
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px',
            letterSpacing: '0.18em', color: '#888', cursor: 'pointer',
          }}
          onMouseEnter={(e) => (e.target.style.color = '#fff')}
          onMouseLeave={(e) => (e.target.style.color = '#888')}
        >
          {action} →
        </button>
      )}
    </div>
  );
}

function HeroStat({ label, value, hint, accent }) {
  return (
    <div style={{
      background: '#0d0d0d', border: '1px solid #1a1a1a',
      padding: '18px 20px', flex: 1, minWidth: '160px',
    }}>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#555' }}>
        {label}
      </div>
      <div style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px',
        color: accent || '#fff', marginTop: '4px', letterSpacing: '0.04em',
      }}>
        {value}
      </div>
      {hint && (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666', marginTop: '2px' }}>
          {hint}
        </div>
      )}
    </div>
  );
}

function TileCard({ auction, now, onView, footerLeft, footerRight }) {
  const cover = (auction.photos && auction.photos[0]) || null;
  const live = ACTIVE_STATUSES.includes(auction.status);
  const closeTimer = live && auction.end_time ? formatTimer(auction.end_time, now) : null;
  return (
    <button
      type="button" onClick={() => onView(auction)}
      style={{
        textAlign: 'left', background: '#0d0d0d', border: '1px solid #1a1a1a',
        padding: 0, cursor: 'pointer', overflow: 'hidden',
        display: 'flex', flexDirection: 'column',
      }}
    >
      <div style={{ aspectRatio: '4 / 3', background: '#0a0a0a', position: 'relative' }}>
        {cover ? (
          <img src={cover} alt={auction.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Bebas Neue', sans-serif", color: '#222', fontSize: '13px', textAlign: 'center', padding: '12px' }}>
            {(auction.title || '').slice(0, 30)}
          </div>
        )}
        {closeTimer && (
          <span style={{
            position: 'absolute', top: '8px', left: '8px',
            background: 'rgba(0,0,0,0.78)', border: '1px solid #2a2a2a',
            fontFamily: "'Bebas Neue', sans-serif", fontSize: '12px', color: '#f5c842',
            padding: '3px 8px', letterSpacing: '0.06em',
          }}>
            {closeTimer}
          </span>
        )}
      </div>
      <div style={{ padding: '12px 14px', borderTop: '1px solid #1a1a1a', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div style={{
          fontFamily: "'Bebas Neue', sans-serif", fontSize: '15px', color: '#fff', letterSpacing: '0.03em',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginBottom: '6px',
        }}>
          {auction.title}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '17px', color: '#f5c842' }}>
            {footerLeft != null ? footerLeft : formatRupees(auction.current_price ?? auction.starting_price, { decimals: 0 })}
          </span>
          <span style={{
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px', letterSpacing: '0.16em', color: '#888',
          }}>
            {footerRight != null ? footerRight : (FORMAT_LABEL[auction.auction_type] || (auction.auction_type || '').toUpperCase())}
          </span>
        </div>
      </div>
    </button>
  );
}

function NotificationLine({ item, onClick }) {
  const isHigh = item.priority === 'high';
  const unread = !item.read;
  return (
    <div
      onClick={onClick}
      style={{
        padding: '10px 14px', cursor: 'pointer',
        borderLeft: `3px solid ${unread ? (isHigh ? '#ef4444' : '#f5c842') : 'transparent'}`,
        background: unread ? 'rgba(245,200,66,0.04)' : 'transparent',
        borderBottom: '1px solid #1a1a1a',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = '#111'; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = unread ? 'rgba(245,200,66,0.04)' : 'transparent'; }}
    >
      <div style={{
        fontFamily: "'Barlow', sans-serif", fontSize: '13px',
        color: unread ? '#fff' : '#888', fontWeight: unread ? 600 : 400,
      }}>
        {item.title}
      </div>
      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666', marginTop: '2px' }}>
        {item.message} · {relativeTime(item.created_at)}
      </div>
    </div>
  );
}

// ── Main ──
export default function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());

  const [activeBids, setActiveBids] = useState([]);
  const [wonAuctions, setWonAuctions] = useState([]);
  const [myListings, setMyListings] = useState([]);
  const [watchlist, setWatchlist] = useState([]);
  const [closingSoon, setClosingSoon] = useState([]);
  const [recentNotifications, setRecentNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [historyRes, listingsRes, watchRes, closingRes, notifRes] = await Promise.all([
        api.get('/users/me/history').catch(() => ({ data: {} })),
        api.get('/auctions/mine/list').catch(() => ({ data: [] })),
        api.get('/watchlist').catch(() => ({ data: [] })),
        api.get('/auctions', { params: { closing_soon: true, limit: 4 } }).catch(() => ({ data: { items: [] } })),
        api.get('/notifications').catch(() => ({ data: { items: [], unread: 0 } })),
      ]);
      const hist = historyRes.data || {};
      const bidHistory = Array.isArray(hist.bid_history) ? hist.bid_history : [];
      // Active bid_history rows have result === 'active' (auction is still open).
      setActiveBids(bidHistory.filter((row) => row.result === 'active' && row.auction).slice(0, 4));
      setWonAuctions(Array.isArray(hist.won) ? hist.won.slice(0, 4) : []);
      const listings = Array.isArray(listingsRes.data) ? listingsRes.data : (listingsRes.data?.items || []);
      setMyListings(listings);
      const watch = Array.isArray(watchRes.data) ? watchRes.data : [];
      setWatchlist(watch);
      const closing = closingRes.data?.items || closingRes.data?.auctions || closingRes.data || [];
      setClosingSoon(Array.isArray(closing) ? closing.slice(0, 4) : []);
      const notifs = notifRes.data || { items: [], unread: 0 };
      setRecentNotifications((notifs.items || []).slice(0, 4));
      setUnreadCount(notifs.unread || 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const winningCount = activeBids.filter((row) => {
      const a = row.auction || {};
      const myMax = Math.max(...(row.bid ? [row.bid.amount] : [0]));
      // For forward: leading if my last bid equals current_price.
      if (a.auction_type === 'forward') return a.current_price != null && Number(a.current_price) === Number(myMax);
      if (a.auction_type === 'reverse') return a.current_price != null && Number(a.current_price) === Number(myMax);
      return false;
    }).length;
    const liveListings = myListings.filter((a) => ACTIVE_STATUSES.includes(a.status)).length;
    return {
      activeBids: activeBids.length,
      winning: winningCount,
      watching: watchlist.length,
      liveListings,
      wonTotal: wonAuctions.length,
    };
  }, [activeBids, watchlist, myListings, wonAuctions]);

  const greeting = useMemo(() => {
    const h = new Date(now).getHours();
    if (h < 5) return 'Good night';
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    if (h < 21) return 'Good evening';
    return 'Good night';
  }, [now]);

  return (
    <Layout title="Dashboard">
      <div style={{ padding: '32px 40px', maxWidth: '1280px' }}>
        {/* Header */}
        <div style={{ marginBottom: '24px' }}>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
            DASHBOARD
          </div>
          <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '36px', letterSpacing: '0.04em', color: '#fff', margin: '4px 0 0' }}>
            {greeting}{user?.display_name ? `, ${user.display_name.split(' ')[0]}` : ''}.
          </h1>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginTop: '4px' }}>
            Snapshot of every auction you\u2019re part of right now.
          </div>
        </div>

        {/* Quick actions */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '24px' }}>
          <button
            onClick={() => navigate('/create')}
            style={{
              fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', letterSpacing: '0.1em',
              color: '#000', background: '#f5c842', border: 'none', padding: '11px 20px', cursor: 'pointer',
            }}
          >
            + CREATE LISTING
          </button>
          <button
            onClick={() => navigate('/auctions')}
            style={{
              fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', letterSpacing: '0.1em',
              color: '#fff', background: 'transparent', border: '1px solid #2a2a2a', padding: '11px 20px', cursor: 'pointer',
            }}
          >
            BROWSE AUCTIONS
          </button>
          <button
            onClick={() => navigate('/join')}
            style={{
              fontFamily: "'Bebas Neue', sans-serif", fontSize: '14px', letterSpacing: '0.1em',
              color: '#fff', background: 'transparent', border: '1px solid #2a2a2a', padding: '11px 20px', cursor: 'pointer',
            }}
          >
            JOIN PRIVATE
          </button>
        </div>

        {/* Stats */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginBottom: '32px' }}>
          <HeroStat label="ACTIVE BIDS" value={stats.activeBids} hint={stats.winning ? `${stats.winning} winning` : null} />
          <HeroStat label="WATCHING" value={stats.watching} accent="#f5c842" />
          <HeroStat label="LIVE LISTINGS" value={stats.liveListings} hint={`${myListings.length} total`} />
          <HeroStat label="WINS" value={stats.wonTotal} />
          <HeroStat label="UNREAD" value={unreadCount} accent={unreadCount > 0 ? '#ef4444' : '#fff'} />
        </div>

        {loading ? (
          <div style={{ padding: '40px 0', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
            Loading dashboard...
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: '24px' }}>
            {/* Left column */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '28px', minWidth: 0 }}>

              {/* Closing soon */}
              <div>
                <SectionHeader label="CLOSING SOON" action={closingSoon.length ? 'BROWSE ALL' : null} onAction={() => navigate('/auctions')} />
                {closingSoon.length === 0 ? (
                  <EmptyMini text="No auctions closing in the next few minutes." />
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                    {closingSoon.map((a) => (
                      <TileCard key={a.id} auction={a} now={now} onView={(x) => navigate(`/auctions/${x.id}`)} />
                    ))}
                  </div>
                )}
              </div>

              {/* My active bids */}
              <div>
                <SectionHeader
                  label="YOUR ACTIVE BIDS"
                  action={activeBids.length ? 'VIEW ALL' : null}
                  onAction={() => navigate('/my-bids')}
                />
                {activeBids.length === 0 ? (
                  <EmptyMini
                    text="You don't have any active bids yet."
                    cta="BROWSE AUCTIONS"
                    onCta={() => navigate('/auctions')}
                  />
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                    {activeBids.map((row) => (
                      <TileCard
                        key={row.bid?.id || row.auction?.id}
                        auction={row.auction}
                        now={now}
                        onView={(x) => navigate(`/auctions/${x.id}`)}
                        footerLeft={formatRupees(row.bid?.amount, { decimals: 0 })}
                        footerRight={`YOUR BID`}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* My listings */}
              <div>
                <SectionHeader
                  label="YOUR LIVE LISTINGS"
                  action={myListings.length ? 'MANAGE' : null}
                  onAction={() => navigate('/listings')}
                />
                {myListings.length === 0 ? (
                  <EmptyMini
                    text="You haven't created any listings yet."
                    cta="+ CREATE LISTING"
                    onCta={() => navigate('/create')}
                  />
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                    {myListings.filter((a) => ACTIVE_STATUSES.includes(a.status) || a.status === 'PUBLISHED').slice(0, 4).map((a) => (
                      <TileCard
                        key={a.id} auction={a} now={now}
                        onView={(x) => navigate(`/auctions/${x.id}`)}
                        footerRight={`${a.bid_count ?? 0} BIDS`}
                      />
                    ))}
                    {myListings.filter((a) => ACTIVE_STATUSES.includes(a.status) || a.status === 'PUBLISHED').length === 0 && (
                      <EmptyMini text="No live listings — your drafts are visible on /listings." />
                    )}
                  </div>
                )}
              </div>

              {/* Wins */}
              {wonAuctions.length > 0 && (
                <div>
                  <SectionHeader label="RECENT WINS" />
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                    {wonAuctions.map((a) => (
                      <TileCard
                        key={a.id} auction={a} now={now}
                        onView={(x) => navigate(`/auctions/${x.id}`)}
                        footerLeft={formatRupees(a.winning_amount, { decimals: 0 })}
                        footerRight="WON"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right column */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
              {/* Notifications widget */}
              <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a' }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid #1a1a1a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
                    NOTIFICATIONS{unreadCount > 0 ? ` · ${unreadCount} UNREAD` : ''}
                  </span>
                  <button
                    type="button" onClick={() => navigate('/notifications')}
                    style={{
                      background: 'transparent', border: 'none', padding: 0,
                      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
                      letterSpacing: '0.18em', color: '#888', cursor: 'pointer',
                    }}
                  >
                    SEE ALL →
                  </button>
                </div>
                {recentNotifications.length === 0 ? (
                  <div style={{ padding: '20px 16px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
                    Nothing new right now.
                  </div>
                ) : (
                  <div>
                    {recentNotifications.map((n) => (
                      <NotificationLine
                        key={n.id} item={n}
                        onClick={() => {
                          if (n.auction_id) navigate(`/auctions/${n.auction_id}`);
                          else navigate('/notifications');
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Watchlist preview */}
              <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a' }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid #1a1a1a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
                    WATCHLIST
                  </span>
                  <button
                    type="button" onClick={() => navigate('/watchlist')}
                    style={{
                      background: 'transparent', border: 'none', padding: 0,
                      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
                      letterSpacing: '0.18em', color: '#888', cursor: 'pointer',
                    }}
                  >
                    SEE ALL →
                  </button>
                </div>
                {watchlist.length === 0 ? (
                  <div style={{ padding: '20px 16px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
                    You haven\u2019t watched any auctions yet.
                  </div>
                ) : (
                  <div>
                    {watchlist.slice(0, 4).map((a) => {
                      const live = ACTIVE_STATUSES.includes(a.status);
                      const closeTimer = live && a.end_time ? formatTimer(a.end_time, now) : null;
                      return (
                        <div
                          key={a.id}
                          onClick={() => navigate(`/auctions/${a.id}`)}
                          style={{
                            padding: '12px 16px', borderBottom: '1px solid #1a1a1a', cursor: 'pointer',
                            display: 'grid', gridTemplateColumns: '40px 1fr auto', gap: '12px', alignItems: 'center',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = '#111'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                        >
                          <div style={{ width: '40px', height: '40px', background: '#0a0a0a', overflow: 'hidden', border: '1px solid #1a1a1a' }}>
                            {a.photos && a.photos[0] ? (
                              <img src={a.photos[0]} alt={a.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                            ) : (
                              <div style={{ width: '100%', height: '100%', background: '#1a1a1a' }} />
                            )}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {a.title}
                            </div>
                            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666' }}>
                              {formatRupees(a.current_price ?? a.starting_price, { decimals: 0 })} · {a.status}
                            </div>
                          </div>
                          {closeTimer && (
                            <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '13px', color: '#f5c842' }}>
                              {closeTimer}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}

function EmptyMini({ text, cta, onCta }) {
  return (
    <div style={{
      padding: '24px 16px', textAlign: 'center', border: '1px dashed #1f1f1f',
      background: '#0a0a0a',
    }}>
      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginBottom: cta ? '12px' : 0 }}>
        {text}
      </div>
      {cta && (
        <button
          onClick={onCta}
          style={{
            fontFamily: "'Bebas Neue', sans-serif", fontSize: '12px', letterSpacing: '0.1em',
            color: '#000', background: '#f5c842', border: 'none', padding: '8px 14px', cursor: 'pointer',
          }}
        >
          {cta}
        </button>
      )}
    </div>
  );
}
