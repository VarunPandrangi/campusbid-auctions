import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import Button from '../components/Button';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';
import { isPdfUrl, PdfTile } from '../lib/attachments';

const FORMATS = [
  { key: 'forward', label: 'FORWARD' },
  { key: 'reverse', label: 'REVERSE' },
  { key: 'dutch', label: 'DUTCH' },
  { key: 'sealed_bid', label: 'SEALED BID' },
];

const SORTS = [
  { key: 'ending', label: 'ENDING SOONEST' },
  { key: 'newest', label: 'NEWEST FIRST' },
  { key: 'price_low', label: 'PRICE: LOW TO HIGH' },
  { key: 'price_high', label: 'PRICE: HIGH TO LOW' },
  { key: 'active', label: 'MOST BIDS' },
];

const ACTIVE_STATUSES = ['OPEN', 'EXTENDED'];

const PAGE_LIMIT = 20;

function formatTimer(endTime, now) {
  if (!endTime) return null;
  const diff = new Date(endTime).getTime() - now;
  if (diff <= 0) return 'ENDED';
  const total = Math.floor(diff / 1000);
  const days = Math.floor(total / 86400);
  if (days >= 1) return `${days}D ${String(Math.floor((total % 86400) / 3600)).padStart(2, '0')}H`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatLabel(type) {
  if (!type) return 'FORWARD';
  if (type === 'sealed_bid') return 'SEALED BID';
  return type.toUpperCase();
}

function priceLabelFor(auction) {
  switch (auction.auction_type) {
    case 'dutch': return 'PRICE (DROPPING)';
    case 'reverse': return 'CURRENT LOW';
    case 'sealed_bid': return 'STARTING';
    default: return 'CURRENT BID';
  }
}

function priceValueFor(auction) {
  if (auction.auction_type === 'sealed_bid') return auction.starting_price ?? auction.current_price;
  return auction.current_price ?? auction.starting_price;
}

function ProxyHelp({ direction = 'forward' }) {
  const [open, setOpen] = useState(false);
  const copy = direction === 'reverse'
    ? 'Proxy floor lets you set the lowest amount you will accept. We will auto-bid down to your floor to keep you leading.'
    : 'Proxy max lets you set the highest amount you will pay. We will auto-bid in required increments up to your max.';
  return (
    <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Proxy bidding info"
        style={{
          width: '18px', height: '18px', borderRadius: '50%',
          border: '1px solid #333', background: '#0a0a0a', color: '#f5c842',
          fontFamily: "'Barlow Condensed', sans-serif", fontSize: '12px',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', padding: 0,
        }}
      >
        i
      </button>
      {open && (
        <span
          style={{
            position: 'absolute', top: '26px', right: 0,
            minWidth: '220px', maxWidth: '260px',
            background: '#0d0d0d', border: '1px solid #2a2a2a',
            color: '#cfcfcf', padding: '10px 12px', zIndex: 10,
            fontFamily: "'Barlow', sans-serif", fontSize: '11px', lineHeight: 1.4,
          }}
        >
          {copy}
        </span>
      )}
    </span>
  );
}

// ── Auction card ──
function AuctionCard({ auction, now, onPlaceBid, onView }) {
  const cover = auction.photos?.[0];
  const coverIsPdf = isPdfUrl(cover);
  const rawTimer = formatTimer(auction.end_time, now);
  const isDutch = auction.auction_type === 'dutch';
  const canBid = ACTIVE_STATUSES.includes(auction.status);
  // If the auction is still active (OPEN / EXTENDED) but its end_time has
  // ticked past the current clock, the backend's auto-close just hasn't run
  // yet — show 'CLOSING' instead of misleading 'ENDED'. Hide the badge when
  // the auction isn't active at all.
  const timer = rawTimer === 'ENDED'
    ? (canBid ? 'CLOSING' : null)
    : rawTimer;
  const price = priceValueFor(auction);

  return (
    <div style={{
      background: '#0d0d0d', border: '1px solid #1a1a1a',
      display: 'flex', flexDirection: 'column', overflow: 'hidden',
      transition: 'border-color 0.15s, transform 0.15s',
    }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = '#2a2a2a'; }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = '#1a1a1a'; }}
    >
      <button
        type="button"
        onClick={onView}
        title="View auction details"
        style={{
          position: 'relative', aspectRatio: '4 / 3', background: '#0a0a0a',
          borderBottom: '1px solid #1a1a1a', overflow: 'hidden',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: 0, border: 'none', cursor: 'pointer', width: '100%',
        }}>
        {cover ? (
          coverIsPdf ? (
            <>
              <PdfTile />
              <span style={{
                position: 'absolute', bottom: '12px',
                background: '#f5c842', color: '#000',
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700,
                fontSize: '10px', letterSpacing: '0.16em', padding: '5px 12px',
              }}>OPEN PDF →</span>
            </>
          ) : (
            <img src={cover} alt={auction.title}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
          )
        ) : (
          <div style={{
            width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.06em',
            color: '#2a2a2a', padding: '20px', textAlign: 'center',
          }}>
            {auction.title}
          </div>
        )}
        {timer && (
          <div style={{
            position: 'absolute', top: '12px', left: '12px',
            background: timer === 'CLOSING' ? '#ef4444' : '#f5c842',
            color: timer === 'CLOSING' ? '#fff' : '#000',
            padding: '5px 10px',
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px',
            letterSpacing: '0.12em',
          }}>{timer}</div>
        )}
        {auction.reserve_met && (
          <div style={{
            position: 'absolute', top: '12px', right: '12px',
            background: 'rgba(0,0,0,0.7)', color: '#22c55e', padding: '4px 8px',
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
            letterSpacing: '0.15em', border: '1px solid rgba(34,197,94,0.3)',
          }}>RESERVE MET</div>
        )}
      </button>

      <div style={{ padding: '16px', flex: 1, display: 'flex', flexDirection: 'column' }}>
        <button
          type="button"
          onClick={onView}
          style={{
            background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
            textAlign: 'left',
            fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.04em',
            color: '#fff', marginBottom: '10px', lineHeight: '1.2',
          }}
        >
          {auction.title}
        </button>
        <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#444', marginBottom: '4px' }}>
          {priceLabelFor(auction)}
        </div>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: '#f5c842', marginBottom: '4px' }}>
          {price != null ? `₹${Number(price).toFixed(2)}` : '—'}
        </div>
        {auction.bid_count != null && (
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#555', marginBottom: '12px' }}>
            {auction.bid_count} {auction.bid_count === 1 ? 'bid' : 'bids'}
          </div>
        )}
        <div style={{ display: 'flex', gap: '6px', marginBottom: '14px', flexWrap: 'wrap' }}>
          <span style={{
            background: '#1a1a1a', color: '#ccc', padding: '4px 8px',
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em',
          }}>
            {formatLabel(auction.auction_type)}
          </span>
          {auction.university_name && (
            <span style={{
              background: '#1a1a1a', color: '#888', padding: '4px 8px',
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em',
            }}>
              {auction.university_name.toUpperCase()}
            </span>
          )}
        </div>

        <div style={{ flex: 1 }} />

        <Button
          onClick={() => onPlaceBid(auction)}
          disabled={!canBid}
          fullWidth
          style={{
            fontSize: '14px', padding: '12px 14px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}
        >
          <span>
            {!canBid ? (auction.status === 'PUBLISHED' ? 'OPENS SOON' : 'CLOSED')
              : isDutch ? `BUY NOW @ ₹${Number(auction.current_price ?? 0).toFixed(2)}`
                : 'PLACE BID'}
          </span>
          {canBid && <span style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>→</span>}
        </Button>
      </div>
    </div>
  );
}

// ── Place-bid / Dutch-accept modal ──
function PlaceBidModal({ auction, onClose, onSuccess }) {
  const [amount, setAmount] = useState('');
  const [proxy, setProxy] = useState('');
  const [showProxy, setShowProxy] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isForward = auction.auction_type === 'forward';
  const isReverse = auction.auction_type === 'reverse';
  const isSealed = auction.auction_type === 'sealed_bid';
  const isDutch = auction.auction_type === 'dutch';
  const bidCount = auction.bid_count || 0;

  let suggestion = null;
  let hint = '';
  if (isForward) {
    suggestion = bidCount === 0
      ? Number(auction.starting_price)
      : Number(auction.current_price ?? auction.starting_price ?? 0) + Number(auction.increment_amount ?? 1);
    hint = `Minimum bid: ₹${suggestion.toFixed(2)}`;
  } else if (isReverse) {
    suggestion = bidCount === 0
      ? Number(auction.ceiling_price ?? auction.current_price ?? 0)
      : Number(auction.current_price ?? auction.ceiling_price ?? 0) - Number(auction.decrement_amount ?? 1);
    hint = `Maximum bid: ₹${suggestion.toFixed(2)} — bid below the current low to lead.`;
  } else if (isSealed) {
    suggestion = Number(auction.starting_price ?? 0);
    hint = `Minimum bid: ₹${suggestion.toFixed(2)} — sealed, one bid only.`;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (isDutch) {
      setSubmitting(true);
      try {
        const { data } = await api.post(`/auctions/${auction.id}/dutch/accept`);
        onSuccess({ message: 'Purchase confirmed at the current price.', auction: data?.auction });
      } catch (err) {
        setError(err.response?.data?.detail || 'Could not confirm purchase. Try again.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const val = parseFloat(amount);
    if (!val || val < 1) {
      setError('Bid amount must be at least ₹1.');
      return;
    }
    const payload = { amount: val };
    if (showProxy && proxy) {
      const proxyVal = parseFloat(proxy);
      if (!proxyVal) { setError('Invalid proxy amount.'); return; }
      payload.proxy_amount = proxyVal;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post(`/auctions/${auction.id}/bids`, payload);
      onSuccess({ message: `Bid of ₹${val.toFixed(2)} placed. View it on My Bids.`, auction: data?.auction });
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not place bid. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}
      onClick={onClose}
    >
      <div
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth: '460px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '24px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <div style={{ width: '14px', height: '3px', background: '#f5c842' }} />
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#f5c842' }}>
              {isDutch ? 'CONFIRM PURCHASE' : isSealed ? 'SEALED BID' : 'PLACE BID'}
            </span>
          </div>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', letterSpacing: '0.04em', color: '#fff' }}>
            {auction.title}
          </div>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#666', marginTop: '6px' }}>
            {formatLabel(auction.auction_type)}
            {auction.university_name ? ` · ${auction.university_name.toUpperCase()}` : ''}
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div style={{
              background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
              padding: '10px 14px', marginBottom: '16px',
              fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444',
            }}>
              {error}
            </div>
          )}

          {isDutch ? (
            <div>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.15em', color: '#666', marginBottom: '8px' }}>
                CURRENT PRICE
              </div>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '40px', color: '#f5c842', marginBottom: '16px', letterSpacing: '0.03em' }}>
                ₹{Number(auction.current_price ?? 0).toFixed(2)}
              </div>
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888', marginBottom: '20px', lineHeight: '1.5' }}>
                Price drops by ₹{Number(auction.decrement_amount ?? 1).toFixed(2)} every {auction.decrement_interval_seconds || 60} seconds.
                Confirm now to lock in the current price, or wait for it to drop further.
              </div>
            </div>
          ) : (
            <>
              <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#666', marginBottom: '6px' }}>
                YOUR BID (₹)
              </label>
              <input
                type="number" min="1" step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={suggestion != null ? suggestion.toFixed(2) : 'Amount'}
                autoFocus
                style={{
                  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Barlow', sans-serif", fontSize: '20px', padding: '12px 16px',
                  outline: 'none', boxSizing: 'border-box',
                }}
                onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
                onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
              />
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '6px' }}>{hint}</div>

              {(isForward || isReverse) && (
                <div style={{ marginTop: '18px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Button
                      type="button" variant="ghost" size="sm"
                      onClick={() => setShowProxy((s) => !s)}
                      style={{ fontSize: '11px', padding: 0, color: showProxy ? '#f5c842' : '#666' }}
                    >
                      {showProxy ? '− HIDE PROXY' : `+ ADD PROXY ${isForward ? 'MAX' : 'FLOOR'}`}
                    </Button>
                    <ProxyHelp direction={isForward ? 'forward' : 'reverse'} />
                  </div>
                  {showProxy && (
                    <div style={{ marginTop: '10px' }}>
                      <input
                        type="number" min="1" step="0.01"
                        value={proxy}
                        onChange={(e) => setProxy(e.target.value)}
                        placeholder={isForward ? 'Maximum auto-bid' : 'Minimum auto-bid'}
                        style={{
                          width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                          fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '10px 14px',
                          outline: 'none', boxSizing: 'border-box',
                        }}
                        onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
                        onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
                      />
                      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#444', marginTop: '4px' }}>
                        We&apos;ll auto-bid for you up to {isForward ? 'this maximum' : 'this floor'}.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: '24px' }}>
            <Button type="button" variant="secondary" onClick={onClose} style={{ flex: 1, fontSize: '14px' }}>
              CANCEL
            </Button>
            <Button type="submit" disabled={submitting} style={{ flex: 2, fontSize: '14px' }}>
              {submitting ? 'SUBMITTING...' : isDutch ? 'CONFIRM PURCHASE' : 'PLACE BID'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Page ──
export default function LiveAuctionsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [auctions, setAuctions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cursor, setCursor] = useState('');
  const [hasMore, setHasMore] = useState(false);

  const [tenants, setTenants] = useState([]);
  const [filters, setFilters] = useState({
    keyword: '', formats: [], university: '',
    minPrice: '', maxPrice: '', sort: 'ending', closingSoon: false,
  });
  const [keywordInput, setKeywordInput] = useState('');

  const [bidModalAuction, setBidModalAuction] = useState(null);
  const [toast, setToast] = useState('');

  // Single shared 1s tick for card timers, no per-card intervals.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Load tenants once for the university filter.
  useEffect(() => {
    api.get('/tenants').then((res) => setTenants(res.data || [])).catch(() => {});
  }, []);

  // Debounce keyword.
  const keywordTimer = useRef(null);
  useEffect(() => {
    if (keywordTimer.current) clearTimeout(keywordTimer.current);
    keywordTimer.current = setTimeout(() => {
      setFilters((f) => (f.keyword === keywordInput ? f : { ...f, keyword: keywordInput }));
    }, 350);
    return () => keywordTimer.current && clearTimeout(keywordTimer.current);
  }, [keywordInput]);

  const buildParams = useCallback((cur, { fresh = false } = {}) => {
    const p = { limit: PAGE_LIMIT };
    if (filters.keyword) p.keyword = filters.keyword;
    // Backend accepts a comma-separated list of formats — multi-select goes server-side
    // so pagination stays correct.
    if (filters.formats.length > 0) p.format = filters.formats.join(',');
    if (filters.university) p.university = filters.university;
    if (filters.minPrice) p.min_price = parseFloat(filters.minPrice);
    if (filters.maxPrice) p.max_price = parseFloat(filters.maxPrice);
    if (filters.sort) p.sort = filters.sort;
    if (filters.closingSoon) p.closing_soon = true;
    if (fresh) p.fresh = true;
    if (cur) p.cursor = cur;
    return p;
  }, [filters]);

  // (Re)fetch when filters change.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api.get('/auctions', { params: buildParams('') })
      .then(({ data }) => {
        if (cancelled) return;
        setAuctions(data.items || []);
        const next = data.next_cursor || data.cursor || '';
        setCursor(next);
        setHasMore(Boolean(next));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.response?.data?.detail || 'Failed to load auctions.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [buildParams]);

  const loadMore = async () => {
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const { data } = await api.get('/auctions', { params: buildParams(cursor) });
      setAuctions((prev) => [...prev, ...(data.items || [])]);
      const next = data.next_cursor || data.cursor || '';
      setCursor(next);
      setHasMore(Boolean(next));
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to load more auctions.');
    } finally {
      setLoading(false);
    }
  };

  const toggleFormat = (key) => {
    setFilters((f) => ({
      ...f,
      formats: f.formats.includes(key) ? f.formats.filter((x) => x !== key) : [...f.formats, key],
    }));
  };

  const resetFilters = () => {
    setKeywordInput('');
    setFilters({
      keyword: '', formats: [], university: '',
      minPrice: '', maxPrice: '', sort: 'ending', closingSoon: false,
    });
  };

  const handleBidClick = (auction) => {
    if (!user) { navigate('/login'); return; }
    if (auction.seller_id === user.id) {
      setError('You cannot bid on your own auction.');
      setTimeout(() => setError(''), 3500);
      return;
    }
    setBidModalAuction(auction);
  };

  const handleBidSuccess = async ({ message, auction: updatedAuction } = {}) => {
    setBidModalAuction(null);
    setToast(message || 'Bid placed.');
    setTimeout(() => setToast(''), 4000);
    if (updatedAuction?.id) {
      setAuctions((prev) => prev.map((a) => (a.id === updatedAuction.id ? { ...a, ...updatedAuction } : a)));
    }
    // Refresh the list so prices/bid counts/status stay in sync with the backend.
    setLoading(true);
    try {
      const { data } = await api.get('/auctions', { params: buildParams('', { fresh: true }) });
      setAuctions(data.items || []);
      const next = data.next_cursor || data.cursor || '';
      setCursor(next);
      setHasMore(Boolean(next));
    } catch {
      // toast already shown — silently ignore refresh errors
    } finally {
      setLoading(false);
    }
  };

  const totalLabel = useMemo(() => String(auctions.length + (hasMore ? '+' : '')), [auctions.length, hasMore]);

  return (
    <Layout title="Live Auctions">
      <div style={{ padding: '32px 40px', maxWidth: '1400px' }}>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: '28px', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
              <div style={{ width: '16px', height: '3px', background: '#f5c842' }} />
              <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.2em', color: '#f5c842', textTransform: 'uppercase' }}>
                Marketplace
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px' }}>
              <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '42px', letterSpacing: '0.04em', color: '#fff', margin: 0 }}>LIVE AUCTIONS</h1>
              <span style={{
                background: '#f5c842', color: '#000', padding: '3px 10px',
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '16px', letterSpacing: '0.06em',
              }}>
                {totalLabel}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <label style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#666' }}>SORT BY</label>
            <select
              value={filters.sort}
              onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}
              style={{
                background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px',
                letterSpacing: '0.12em', padding: '8px 12px', cursor: 'pointer',
              }}
            >
              {SORTS.map((s) => (
                <option key={s.key} value={s.key} style={{ background: '#111' }}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: '28px', alignItems: 'flex-start' }}>

          {/* Filters */}
          <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '20px', position: 'sticky', top: '70px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
              <div style={{ width: '12px', height: '12px', background: '#f5c842' }} />
              <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '16px', letterSpacing: '0.1em', color: '#fff' }}>FILTERS</span>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#666', marginBottom: '6px' }}>SEARCH</label>
              <input
                type="text" value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="Title, description..."
                style={{
                  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Barlow', sans-serif", fontSize: '13px', padding: '8px 12px',
                  outline: 'none', boxSizing: 'border-box',
                }}
                onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
                onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
              />
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#666', marginBottom: '8px' }}>AUCTION FORMAT</label>
              {FORMATS.map((f) => {
                const checked = filters.formats.includes(f.key);
                return (
                  <label key={f.key} style={{
                    display: 'flex', alignItems: 'center', gap: '10px',
                    padding: '8px 10px', marginBottom: '6px', cursor: 'pointer',
                    background: checked ? 'rgba(245,200,66,0.06)' : 'transparent',
                    border: `1px solid ${checked ? '#f5c842' : '#1f1f1f'}`,
                  }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFormat(f.key)}
                      style={{ accentColor: '#f5c842' }}
                    />
                    <span style={{
                      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px',
                      letterSpacing: '0.12em', color: checked ? '#f5c842' : '#aaa',
                    }}>
                      {f.label}
                    </span>
                  </label>
                );
              })}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#666', marginBottom: '6px' }}>UNIVERSITY</label>
              <select
                value={filters.university}
                onChange={(e) => setFilters((f) => ({ ...f, university: e.target.value }))}
                style={{
                  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Barlow', sans-serif", fontSize: '13px', padding: '8px 12px',
                  cursor: 'pointer', boxSizing: 'border-box',
                }}
              >
                <option value="">All universities</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id} style={{ background: '#111' }}>{t.name}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.15em', color: '#666', marginBottom: '6px' }}>CURRENT BID (₹)</label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input
                  type="number" min="0" step="1" placeholder="Min"
                  value={filters.minPrice}
                  onChange={(e) => setFilters((f) => ({ ...f, minPrice: e.target.value }))}
                  style={{
                    flex: 1, minWidth: 0, background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                    fontFamily: "'Barlow', sans-serif", fontSize: '13px', padding: '8px 12px',
                    outline: 'none', boxSizing: 'border-box',
                  }}
                />
                <span style={{ color: '#444' }}>—</span>
                <input
                  type="number" min="0" step="1" placeholder="Max"
                  value={filters.maxPrice}
                  onChange={(e) => setFilters((f) => ({ ...f, maxPrice: e.target.value }))}
                  style={{
                    flex: 1, minWidth: 0, background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                    fontFamily: "'Barlow', sans-serif", fontSize: '13px', padding: '8px 12px',
                    outline: 'none', boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <label style={{
              display: 'flex', alignItems: 'center', gap: '10px',
              padding: '8px 10px', marginBottom: '16px', cursor: 'pointer',
              border: `1px solid ${filters.closingSoon ? '#f5c842' : '#1f1f1f'}`,
              background: filters.closingSoon ? 'rgba(245,200,66,0.06)' : 'transparent',
            }}>
              <input
                type="checkbox" checked={filters.closingSoon}
                onChange={(e) => setFilters((f) => ({ ...f, closingSoon: e.target.checked }))}
                style={{ accentColor: '#f5c842' }}
              />
              <span style={{
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px',
                letterSpacing: '0.12em', color: filters.closingSoon ? '#f5c842' : '#aaa',
              }}>
                CLOSING SOON
              </span>
            </label>

            <Button variant="secondary" onClick={resetFilters} fullWidth style={{ fontSize: '14px' }}>
              CLEAR FILTERS
            </Button>
          </div>

          {/* Grid */}
          <div>
            {error && (
              <div style={{
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                padding: '12px 16px', marginBottom: '16px',
                fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444',
              }}>
                {error}
              </div>
            )}

            {loading && auctions.length === 0 ? (
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#444', padding: '60px 0', textAlign: 'center' }}>
                Loading auctions...
              </div>
            ) : auctions.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 0' }}>
                <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: '#1f1f1f', marginBottom: '12px' }}>NO AUCTIONS FOUND</div>
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginBottom: '24px' }}>
                  Try clearing filters, or list one yourself.
                </div>
                <Button onClick={() => navigate('/create')} style={{ fontSize: '14px', padding: '12px 24px' }}>
                  CREATE AN AUCTION
                </Button>
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '20px' }}>
                  {auctions.map((a) => (
                    <AuctionCard
                      key={a.id}
                      auction={a}
                      now={now}
                      onPlaceBid={handleBidClick}
                      onView={() => navigate(`/auctions/${a.id}`)}
                    />
                  ))}
                </div>

                {hasMore && (
                  <div style={{ textAlign: 'center', marginTop: '32px' }}>
                    <Button variant="secondary" onClick={loadMore} disabled={loading} style={{ fontSize: '14px', padding: '14px 36px' }}>
                      {loading ? 'LOADING...' : 'LOAD MORE AUCTIONS'}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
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
      </div>

      {bidModalAuction && (
        <PlaceBidModal
          auction={bidModalAuction}
          onClose={() => setBidModalAuction(null)}
          onSuccess={handleBidSuccess}
        />
      )}
    </Layout>
  );
}
