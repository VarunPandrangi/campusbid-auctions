import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import Layout from '../components/Layout';
import Button from '../components/Button';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';
import { payForAuction } from '../lib/payments';
import { isPdfUrl } from '../lib/attachments';
import PdfPreview from '../components/PdfPreview';

// ── constants ──
const ACTIVE_STATUSES = ['OPEN', 'EXTENDED'];
const TERMINAL_STATUSES = ['AWARDED', 'FAILED', 'CANCELLED', 'ARCHIVED'];

const FORMAT_LABEL = {
  forward: 'FORWARD',
  reverse: 'REVERSE',
  sealed_bid: 'SEALED BID',
  dutch: 'DUTCH',
};

const STATUS_STYLE = {
  DRAFT: { color: '#888', bg: 'rgba(255,255,255,0.05)', border: '#2a2a2a' },
  PUBLISHED: { color: '#60a5fa', bg: 'rgba(96,165,250,0.08)', border: 'rgba(96,165,250,0.3)' },
  OPEN: { color: '#22c55e', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.3)' },
  EXTENDED: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
  AWARDED: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
  FAILED: { color: '#ef4444', bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.3)' },
  CANCELLED: { color: '#888', bg: 'rgba(255,255,255,0.04)', border: '#333' },
  ARCHIVED: { color: '#555', bg: 'rgba(255,255,255,0.02)', border: '#222' },
};

// ── helpers ──
function formatTimer(targetIso, now, { compact = false } = {}) {
  if (!targetIso) return null;
  const diff = new Date(targetIso).getTime() - now;
  if (diff <= 0) return 'ENDED';
  const total = Math.floor(diff / 1000);
  const days = Math.floor(total / 86400);
  if (days >= 1) {
    const hours = Math.floor((total % 86400) / 3600);
    return `${days}D ${String(hours).padStart(2, '0')}H`;
  }
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (compact && h === 0) return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatRupees(amount, { decimals = 2 } = {}) {
  if (amount == null || isNaN(Number(amount))) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function relativeTime(iso, now) {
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
  return `${d}d ago`;
}

function normalizeRankSignal(value) {
  if (!value) return null;
  if (typeof value === 'string') return { signal: value };
  if (typeof value === 'object') return value;
  return null;
}

function StatusBadge({ status }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.DRAFT;
  return (
    <span style={{
      display: 'inline-block', padding: '3px 10px',
      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
      letterSpacing: '0.2em', color: s.color, background: s.bg, border: `1px solid ${s.border}`,
    }}>
      {status}
    </span>
  );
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

// ── Anti-snipe banner ──
function AntiSnipeBanner({ auction, now }) {
  if (!ACTIVE_STATUSES.includes(auction.status)) return null;
  if (!auction.end_time) return null;
  const windowMs = (auction.anti_snipe_window_minutes || 3) * 60 * 1000;
  const remaining = new Date(auction.end_time).getTime() - now;
  if (remaining <= 0 || remaining > windowMs) return null;
  const exhausted = (auction.extension_count || 0) >= (auction.max_extensions || 10);
  const timerText = formatTimer(auction.end_time, now);
  return (
    <div style={{
      background: '#ef4444', color: '#fff', padding: '10px 24px',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, letterSpacing: '0.18em',
    }}>
      <span style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#fff', display: 'inline-block' }} />
        ANTI-SNIPE ACTIVE
        {exhausted && <span style={{ opacity: 0.8 }}>· MAX EXTENSIONS REACHED</span>}
      </span>
      <span style={{ fontSize: '14px', letterSpacing: '0.06em', fontFamily: "'Bebas Neue', sans-serif" }}>{timerText}</span>
    </div>
  );
}

// ── Hero (image / PDF + gallery) ──
function Hero({ auction }) {
  const photos = Array.isArray(auction.photos) ? auction.photos : [];
  const [active, setActive] = useState(0);
  useEffect(() => { setActive(0); }, [auction.id]);
  const cover = photos[active];
  const coverIsPdf = isPdfUrl(cover);
  return (
    <div>
      <div style={{
        position: 'relative', aspectRatio: '4 / 3',
        background: '#0a0a0a', border: '1px solid #1a1a1a', overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {cover ? (
          coverIsPdf ? (
            // Render the PDF as canvas using pdf.js (via react-pdf). The browser
            // never sees a raw PDF MIME type, so its "always download PDFs"
            // setting can't intercept. Works fully offline-ish (just needs the
            // CDN-hosted worker on first load) and inside our own UI shell.
            <PdfPreview url={cover} />
          ) : (
            <img
              src={cover}
              alt={auction.title}
              style={{
                width: '100%', height: '100%',
                objectFit: 'contain', objectPosition: 'center',
                display: 'block',
              }}
            />
          )
        ) : (
          <div style={{
            width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', color: '#222', letterSpacing: '0.06em',
            textAlign: 'center', padding: '24px',
          }}>
            {auction.title}
          </div>
        )}
      </div>
      {photos.length > 1 && (
        <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
          {photos.map((src, i) => {
            const pdf = isPdfUrl(src);
            return (
              <button
                key={i} type="button" onClick={() => setActive(i)}
                title={pdf ? 'PDF document' : 'Photo'}
                style={{
                  width: '64px', height: '64px', flexShrink: 0,
                  background: '#0a0a0a',
                  border: `1px solid ${i === active ? '#f5c842' : '#1f1f1f'}`,
                  padding: 0, cursor: 'pointer', overflow: 'hidden',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                {pdf ? (
                  <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '18px', color: '#ef4444', letterSpacing: '0.05em' }}>PDF</span>
                ) : (
                  <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Bid forms (one per type) ──
function ForwardBidPanel({ auction, myBids, rankSignal, onSubmit, submitting, error }) {
  const bidCount = auction.bid_count || 0;
  const minBid = bidCount === 0
    ? Number(auction.starting_price ?? 0)
    : Number(auction.current_price ?? 0) + Number(auction.increment_amount ?? 1);
  const inc = Number(auction.increment_amount ?? 1);
  const [amount, setAmount] = useState('');
  const [proxy, setProxy] = useState('');
  const [showProxy, setShowProxy] = useState(false);
  const rank = normalizeRankSignal(rankSignal);
  const rankPosition = Number.isFinite(rank?.position) ? rank.position : null;
  const isWinning = rankPosition === 1 || rank?.signal === 'green';

  const submit = (e) => {
    e?.preventDefault?.();
    const val = parseFloat(amount);
    if (!val || val < minBid) return onSubmit({ error: `Minimum bid is ${formatRupees(minBid)}.` });
    const payload = { amount: val };
    if (showProxy && proxy) {
      const p = parseFloat(proxy);
      if (!p) return onSubmit({ error: 'Invalid proxy max.' });
      payload.proxy_amount = p;
    }
    onSubmit({ payload, onAfter: () => { setAmount(''); setProxy(''); } });
  };

  const quickBid = (mult) => {
    const target = Math.max(minBid, Number(auction.current_price ?? 0) + inc * mult);
    onSubmit({ payload: { amount: target } });
  };

  return (
    <div>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#888', marginBottom: '6px' }}>
        CURRENT BID
      </div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '40px', color: '#f5c842', letterSpacing: '0.02em', lineHeight: 1.1 }}>
        {formatRupees(auction.current_price ?? auction.starting_price)}
      </div>
      {auction.reserve_status && (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: auction.reserve_status === 'Met' ? '#22c55e' : '#888', marginTop: '4px' }}>
          {auction.reserve_status === 'Met' ? 'Reserve met.' : 'Reserve not yet met.'}
          {isWinning && ' You hold the highest bid.'}
        </div>
      )}
      {rank && (
        <div style={{
          marginTop: '12px', padding: '8px 12px',
          background: isWinning ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)',
          border: `1px solid ${isWinning ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px',
          letterSpacing: '0.16em', color: isWinning ? '#22c55e' : '#ef4444',
        }}>
          {isWinning ? 'WINNING' : (rankPosition ? `OUTBID · RANK #${rankPosition}` : 'OUTBID')}
        </div>
      )}

      <form onSubmit={submit} style={{ marginTop: '20px' }}>
        {error && <ErrorBox text={error} />}

        {ACTIVE_STATUSES.includes(auction.status) && (
          <>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
              <Button type="button" variant="secondary" size="sm" disabled={submitting} onClick={() => quickBid(1)} style={{ flex: 1, padding: '12px 0' }}>
                +{formatRupees(inc, { decimals: 0 })}
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={submitting} onClick={() => quickBid(5)} style={{ flex: 1, padding: '12px 0' }}>
                +{formatRupees(inc * 5, { decimals: 0 })}
              </Button>
            </div>

            <div style={{ display: 'flex', gap: '0' }}>
              <input
                type="number" min={minBid} step="1"
                value={amount} onChange={(e) => setAmount(e.target.value)}
                placeholder={`${minBid.toFixed(0)}`}
                style={{
                  flex: 1, background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Barlow', sans-serif", fontSize: '16px', padding: '12px 14px',
                  outline: 'none', boxSizing: 'border-box',
                }}
                onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
                onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
              />
              <Button type="submit" disabled={submitting} style={{ fontSize: '15px', padding: '0 22px', borderRadius: 0 }}>
                {submitting ? '...' : 'BID'}
              </Button>
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666', marginTop: '6px' }}>
              Minimum: {formatRupees(minBid)} · Increment: {formatRupees(inc, { decimals: 0 })}
            </div>

            <div style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Button
                  type="button" variant="ghost" size="sm" onClick={() => setShowProxy((s) => !s)}
                  style={{ fontSize: '11px', padding: 0, color: showProxy ? '#f5c842' : '#666' }}
                >
                  {showProxy ? '− HIDE PROXY' : '+ ADD PROXY MAX'}
                </Button>
                <ProxyHelp direction="forward" />
              </div>
              {showProxy && (
                <input
                  type="number" min={minBid + inc} step="1"
                  value={proxy} onChange={(e) => setProxy(e.target.value)}
                  placeholder="Maximum auto-bid"
                  style={{
                    width: '100%', marginTop: '8px',
                    background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                    fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '10px 14px',
                    outline: 'none', boxSizing: 'border-box',
                  }}
                />
              )}
            </div>
          </>
        )}

        {myBids.length > 0 && (
          <div style={{ marginTop: '14px', fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
            Your last bid: {formatRupees(myBids[0].amount)}
          </div>
        )}
      </form>
    </div>
  );
}

function ReverseBidPanel({ auction, myBids, rankSignal, onSubmit, submitting, error }) {
  const bidCount = auction.bid_count || 0;
  const decAmt = Number(auction.decrement_amount ?? 1);
  const ceiling = Number(auction.ceiling_price ?? auction.current_price ?? 0);
  const maxBid = bidCount === 0
    ? ceiling
    : Number(auction.current_price ?? ceiling) - decAmt;
  const [amount, setAmount] = useState('');
  const rank = normalizeRankSignal(rankSignal);
  const rankPosition = Number.isFinite(rank?.position) ? rank.position : null;
  const isWinning = rankPosition === 1 || rank?.signal === 'green';

  const submit = (e) => {
    e?.preventDefault?.();
    const val = parseFloat(amount);
    if (!val || val < 1) return onSubmit({ error: 'Bid must be at least ₹1.' });
    if (val > maxBid) return onSubmit({ error: `Bid must be at most ${formatRupees(maxBid)}.` });
    onSubmit({ payload: { amount: val }, onAfter: () => setAmount('') });
  };

  return (
    <div>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#888', marginBottom: '6px' }}>
        CURRENT LOWEST BID
      </div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '40px', color: '#f5c842', letterSpacing: '0.02em', lineHeight: 1.1 }}>
        {formatRupees(auction.current_price ?? ceiling)}
      </div>
      {rank && (
        <div style={{
          marginTop: '12px', padding: '8px 12px',
          background: isWinning ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)',
          border: `1px solid ${isWinning ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px',
          letterSpacing: '0.16em', color: isWinning ? '#22c55e' : '#ef4444',
        }}>
          {isWinning ? 'YOU HOLD THE LOW BID' : (rankPosition ? `UNDERCUT · RANK #${rankPosition}` : 'UNDERCUT')}
        </div>
      )}

      <form onSubmit={submit} style={{ marginTop: '20px' }}>
        {error && <ErrorBox text={error} />}

        {ACTIVE_STATUSES.includes(auction.status) && (
          <>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#888', marginBottom: '8px' }}>
              UNDERCUT BID
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginBottom: '8px' }}>
              You must bid at most {formatRupees(maxBid)} to take the lead.
            </div>
            <div style={{ display: 'flex', gap: '0' }}>
              <input
                type="number" min="1" max={maxBid} step="1"
                value={amount} onChange={(e) => setAmount(e.target.value)}
                placeholder={`${maxBid.toFixed(0)}`}
                style={{
                  flex: 1, background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Barlow', sans-serif", fontSize: '16px', padding: '12px 14px',
                  outline: 'none', boxSizing: 'border-box',
                }}
                onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
                onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
              />
              <Button type="submit" disabled={submitting} style={{ fontSize: '15px', padding: '0 22px', borderRadius: 0 }}>
                {submitting ? '...' : 'PLACE BID'}
              </Button>
            </div>
          </>
        )}

        {myBids.length > 0 && (
          <div style={{ marginTop: '14px', fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
            Your last bid: {formatRupees(myBids[0].amount)}
          </div>
        )}
      </form>
    </div>
  );
}

function SealedBidPanel({ auction, myBids, onSubmit, submitting, error }) {
  const minBid = Number(auction.starting_price ?? 0);
  const [amount, setAmount] = useState('');
  const alreadyBid = myBids.length > 0;

  const submit = (e) => {
    e?.preventDefault?.();
    const val = parseFloat(amount);
    if (!val || val < minBid) return onSubmit({ error: `Bid must be at least ${formatRupees(minBid)}.` });
    onSubmit({ payload: { amount: val }, onAfter: () => setAmount('') });
  };

  return (
    <div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', letterSpacing: '0.05em', color: '#fff', marginBottom: '4px' }}>
        SUBMIT SECRET BID
      </div>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.16em', color: '#666', marginBottom: '20px' }}>
        CURRENT HIGHEST BID IS HIDDEN
      </div>

      {alreadyBid ? (
        <div style={{
          background: 'rgba(245,200,66,0.06)', border: '1px solid rgba(245,200,66,0.25)',
          padding: '14px 16px', marginBottom: '16px',
        }}>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#f5c842' }}>
            YOUR SEALED BID
          </div>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: '#fff', marginTop: '4px' }}>
            {formatRupees(myBids[0].amount)}
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#888', marginTop: '4px' }}>
            Submitted. The result reveals when the auction closes.
          </div>
        </div>
      ) : (
        <form onSubmit={submit}>
          {error && <ErrorBox text={error} />}

          {auction.status === 'OPEN' && (
            <>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#888', marginBottom: '6px' }}>
                YOUR MAXIMUM OFFER
              </div>
              <input
                type="number" min={minBid} step="1"
                value={amount} onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                style={{
                  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px',
                  padding: '14px 16px', outline: 'none', boxSizing: 'border-box', letterSpacing: '0.04em',
                }}
                onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
                onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
              />
              <div style={{
                marginTop: '14px', padding: '12px 14px',
                background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.25)',
              }}>
                <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#ef4444', marginBottom: '4px' }}>
                  IRREVERSIBLE ACTION
                </div>
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#aaa', lineHeight: 1.5 }}>
                  Sealed bids cannot be revised, lowered, or retracted. By placing this bid you commit to purchasing if yours is the highest valid offer at close.
                </div>
              </div>

              <Button type="submit" disabled={submitting} fullWidth size="lg" style={{ marginTop: '16px', fontSize: '16px' }}>
                {submitting ? 'SUBMITTING...' : 'PLACE ONE-TIME BID'}
              </Button>
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#444', marginTop: '6px', textAlign: 'center' }}>
                Min: {formatRupees(minBid)} · Bids during EXTENDED status are not accepted
              </div>
            </>
          )}
          {auction.status === 'EXTENDED' && (
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888' }}>
              Sealed bids are accepted only during the original OPEN window.
            </div>
          )}
        </form>
      )}
    </div>
  );
}

function DutchBidPanel({ auction, now, onAccept, submitting, error }) {
  const nextDecrement = auction.next_decrement_at;
  const dropTimer = nextDecrement ? formatTimer(nextDecrement, now, { compact: true }) : null;
  return (
    <div>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#888', marginBottom: '6px' }}>
        CURRENT PRICE
        {dropTimer && (
          <span style={{ color: '#f5c842', marginLeft: '8px' }}>· DROPS IN {dropTimer}</span>
        )}
      </div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '56px', color: '#f5c842', letterSpacing: '0.02em', lineHeight: 1, marginBottom: '8px' }}>
        {formatRupees(auction.current_price ?? auction.starting_price, { decimals: 0 })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #1a1a1a', paddingTop: '10px', marginTop: '12px', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.15em', color: '#888' }}>
        <span>DROPPING {formatRupees(auction.decrement_amount, { decimals: 0 })} / {auction.decrement_interval_seconds || 60}s</span>
        <span>FLOOR {formatRupees(auction.floor_price, { decimals: 0 })}</span>
      </div>

      {error && <div style={{ marginTop: '14px' }}><ErrorBox text={error} /></div>}

      {ACTIVE_STATUSES.includes(auction.status) && (
        <>
          <Button
            onClick={onAccept} disabled={submitting}
            fullWidth size="lg"
            style={{ marginTop: '20px', fontSize: '20px', padding: '18px' }}
          >
            {submitting ? 'ACCEPTING...' : 'ACCEPT PRICE'}
          </Button>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666', marginTop: '6px', textAlign: 'center' }}>
            This action is irrevocable.
          </div>
        </>
      )}
    </div>
  );
}

// ── Activity ──
function ActivityPanel({ auction, myBids, sellerBids, isSeller, now }) {
  const isSealedActive = auction.auction_type === 'sealed_bid' && ACTIVE_STATUSES.includes(auction.status);
  // Non-seller in sealed-bid ACTIVE: no activity to show.
  if (isSealedActive && !isSeller) {
    return (
      <div style={panelStyle}>
        <SectionLabel>ACTIVITY</SectionLabel>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '12px 0' }}>
          Bids stay sealed until this auction closes.
        </div>
      </div>
    );
  }

  const useSellerView = isSeller && sellerBids.length > 0;
  const rows = useSellerView ? sellerBids : myBids;
  if (!rows || rows.length === 0) {
    return (
      <div style={panelStyle}>
        <SectionLabel>ACTIVITY</SectionLabel>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '12px 0' }}>
          {isSeller ? 'No bids yet.' : 'No activity yet — be the first to bid.'}
        </div>
      </div>
    );
  }

  return (
    <div style={panelStyle}>
      <SectionLabel>{useSellerView ? 'ALL BIDS' : 'YOUR BIDS'}</SectionLabel>
      {useSellerView && (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '4px' }}>
          Bidder identities are anonymized.
        </div>
      )}
      <div style={{ marginTop: '8px' }}>
        {rows.slice(0, 12).map((b, i) => {
          // For seller view, sellerBids are anonymous (no bidder_id). For non-seller, only own bids — always "you".
          const isYou = !useSellerView;
          const label = useSellerView ? `Bidder #${rows.length - i}` : 'You';
          const initials = useSellerView ? `B${rows.length - i}` : 'YOU';
          return (
            <div key={b.id || i} style={{
              display: 'grid', gridTemplateColumns: '36px 1fr auto',
              gap: '12px', alignItems: 'center', padding: '10px 0',
              borderTop: i === 0 ? 'none' : '1px solid #1a1a1a',
            }}>
              <div style={{
                width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: isYou ? '#f5c842' : '#1a1a1a',
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '11px',
                color: isYou ? '#000' : '#888', letterSpacing: '0.04em',
              }}>
                {initials}
              </div>
              <div>
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#fff' }}>
                  {label}
                </div>
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#555' }}>
                  {relativeTime(b.timestamp || b.created_at, now)}
                </div>
              </div>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '16px', color: '#fff', letterSpacing: '0.03em' }}>
                {formatRupees(b.amount)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Specs ──
function SpecsPanel({ auction }) {
  const items = [
    { label: 'FORMAT', value: FORMAT_LABEL[auction.auction_type] || (auction.auction_type || '').toUpperCase() },
    { label: 'CATEGORY', value: (auction.category || '').toUpperCase() },
    { label: 'CONDITION', value: (auction.condition || '').replace('_', ' ').toUpperCase() },
    { label: 'VISIBILITY', value: (auction.visibility || '').toUpperCase() },
    { label: 'DURATION', value: auction.duration_minutes ? `${auction.duration_minutes} min` : null },
    { label: 'STARTING PRICE', value: auction.starting_price != null ? formatRupees(auction.starting_price, { decimals: 0 }) : null },
    { label: 'INCREMENT', value: auction.auction_type === 'forward' && auction.increment_amount != null ? formatRupees(auction.increment_amount, { decimals: 0 }) : null },
    { label: 'DECREMENT', value: ['reverse', 'dutch'].includes(auction.auction_type) && auction.decrement_amount != null ? formatRupees(auction.decrement_amount, { decimals: 0 }) : null },
    { label: 'CEILING', value: auction.auction_type === 'reverse' && auction.ceiling_price != null ? formatRupees(auction.ceiling_price, { decimals: 0 }) : null },
    { label: 'FLOOR', value: auction.auction_type === 'dutch' && auction.floor_price != null ? formatRupees(auction.floor_price, { decimals: 0 }) : null },
    { label: 'UNIVERSITY', value: auction.university_name || null },
  ].filter((r) => r.value);

  return (
    <div style={panelStyle}>
      <SectionLabel>SPECIFICATIONS</SectionLabel>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '14px', marginTop: '14px' }}>
        {items.map((r) => (
          <div key={r.label} style={{ background: '#0a0a0a', border: '1px solid #1a1a1a', padding: '12px 14px' }}>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#555', marginBottom: '4px' }}>
              {r.label}
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#fff' }}>
              {r.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Seller controls ──
function SellerPanel({ auction, onAction, busy }) {
  const status = auction.status;
  const can = (s) => s.includes(status);
  const [editOpen, setEditOpen] = useState(false);
  const [shareLink, setShareLink] = useState('');
  const [copied, setCopied] = useState('');

  const copy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      // ignore
    }
  };

  const fetchShareLink = async () => {
    try {
      const { data } = await api.get(`/auctions/${auction.id}/share-link`);
      const link = data.share_url || (data.share_path ? `${window.location.origin}${data.share_path}` : '');
      setShareLink(link);
      if (link) copy(link, 'share');
    } catch {
      // ignore
    }
  };

  const isPrivate = auction.visibility === 'private';

  return (
    <div style={{ ...panelStyle, borderColor: 'rgba(245,200,66,0.3)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
        <SectionLabel>SELLER CONTROLS</SectionLabel>
        <span style={{
          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
          letterSpacing: '0.18em', color: '#000', background: '#f5c842', padding: '3px 10px',
        }}>
          PREVIEW MODE
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
        <StatusBadge status={status} />
        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
          Code: <span style={{ color: '#fff', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{auction.code}</span>
        </span>
        <Button type="button" variant="secondary" size="sm" onClick={() => copy(auction.code, 'code')} style={{ fontSize: '10px', padding: '6px 10px' }}>
          {copied === 'code' ? 'COPIED' : 'COPY CODE'}
        </Button>
        {isPrivate && (
          <>
            <Button type="button" variant="secondary" size="sm" onClick={fetchShareLink} style={{ fontSize: '10px', padding: '6px 10px' }}>
              {copied === 'share' ? 'LINK COPIED' : 'GET SHARE LINK'}
            </Button>
            {shareLink && (
              <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11px', color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '320px' }}>
                {shareLink}
              </span>
            )}
          </>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {can(['DRAFT']) && (
          <PrimaryButton disabled={busy} onClick={() => onAction('publish')}>PUBLISH</PrimaryButton>
        )}
        {can(['PUBLISHED']) && (
          <PrimaryButton disabled={busy} onClick={() => onAction('open')}>OPEN NOW</PrimaryButton>
        )}
        {can(['OPEN', 'EXTENDED']) && (
          <SecondaryButton disabled={busy} onClick={() => onAction('close')}>CLOSE EARLY</SecondaryButton>
        )}
        {can(['DRAFT', 'PUBLISHED', 'OPEN', 'EXTENDED']) && (
          <SecondaryButton disabled={busy} onClick={() => setEditOpen(true)}>EDIT</SecondaryButton>
        )}
        {can(['DRAFT', 'PUBLISHED', 'OPEN', 'EXTENDED']) && (
          <DangerButton disabled={busy} onClick={() => onAction('cancel')}>CANCEL</DangerButton>
        )}
        {can(['FAILED', 'CANCELLED']) && (
          <PrimaryButton disabled={busy} onClick={() => onAction('relist')}>RELIST</PrimaryButton>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px', marginTop: '16px' }}>
        <Stat label="WATCHERS" value={(auction.watchers || []).length} />
        <Stat label="BIDS" value={auction.bid_count != null ? auction.bid_count : '—'} />
        <Stat label="EXTENSIONS" value={`${auction.extension_count || 0} / ${auction.max_extensions || 10}`} />
        {isPrivate && <Stat label="JOINED" value={(auction.joined_user_ids || []).length} />}
      </div>

      {auction.status === 'AWARDED' && auction.winner_id && (
        <div style={{ marginTop: '14px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#22c55e' }}>
          Awarded to {auction.winner_id?.slice(0, 8)} at {formatRupees(auction.winning_amount)}.
        </div>
      )}
      {auction.status === 'FAILED' && (
        <div style={{ marginTop: '14px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444' }}>
          Failed: {auction.failure_reason || 'No qualifying bids'}{auction.reserve_gap != null ? ` · gap ${formatRupees(auction.reserve_gap)}` : ''}.
        </div>
      )}

      {editOpen && (
        <EditDescriptionModal
          auction={auction}
          onClose={() => setEditOpen(false)}
          onSaved={(payload) => { setEditOpen(false); onAction('edited', payload); }}
        />
      )}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div style={{ background: '#0a0a0a', border: '1px solid #1a1a1a', padding: '10px 12px' }}>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#555' }}>
        {label}
      </div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', color: '#fff', marginTop: '2px' }}>
        {value}
      </div>
    </div>
  );
}

function EditDescriptionModal({ auction, onClose, onSaved }) {
  const allowedAll = !ACTIVE_STATUSES.includes(auction.status);
  const [form, setForm] = useState({
    title: auction.title || '',
    description: auction.description || '',
    condition: auction.condition || 'good',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async () => {
    setError('');
    setSaving(true);
    try {
      const payload = { description: form.description };
      if (allowedAll) {
        payload.title = form.title;
        payload.condition = form.condition;
      }
      const { data } = await api.patch(`/auctions/${auction.id}`, payload);
      onSaved(data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px',
    }} onClick={onClose}>
      <div
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth: '520px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.04em', color: '#fff' }}>
            EDIT AUCTION
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
            {allowedAll ? 'Editing title, description, and condition.' : 'Active auction — only description can be changed.'}
          </div>
        </div>
        <div style={{ padding: '20px 24px' }}>
          {error && <ErrorBox text={error} />}

          {allowedAll && (
            <div style={{ marginBottom: '14px' }}>
              <Label>Title</Label>
              <input
                type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
                style={inputStyle}
                onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
                onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
              />
            </div>
          )}
          <div style={{ marginBottom: '14px' }}>
            <Label>Description</Label>
            <textarea
              rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
              style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
              onFocus={(e) => (e.target.style.borderColor = '#f5c842')}
              onBlur={(e) => (e.target.style.borderColor = '#2a2a2a')}
            />
          </div>
          {allowedAll && (
            <div style={{ marginBottom: '14px' }}>
              <Label>Condition</Label>
              <select
                value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })}
                style={{ ...inputStyle, cursor: 'pointer' }}
              >
                {['new', 'like_new', 'good', 'fair', 'poor'].map((c) => (
                  <option key={c} value={c} style={{ background: '#111' }}>
                    {c.replace('_', ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
            <SecondaryButton onClick={onClose} disabled={saving} fluid>CANCEL</SecondaryButton>
            <PrimaryButton onClick={handleSave} disabled={saving} fluid>
              {saving ? 'SAVING...' : 'SAVE'}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Payment block (winner pays, seller sees status) ──
function PaymentBlock({ auction, currentUserId, onPaid }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (auction.status !== 'AWARDED') return null;
  const isWinner = currentUserId && currentUserId === auction.winner_id;
  const isSeller = currentUserId && currentUserId === auction.seller_id;
  if (!isWinner && !isSeller) return null;

  const status = auction.payment_status || 'UNPAID';

  const handlePay = async () => {
    setError('');
    setBusy(true);
    try {
      await payForAuction({ auctionId: auction.id, onSuccess: onPaid });
    } catch (err) {
      if (err?.message && err.message !== 'Payment cancelled') {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  // Visual presets per state
  const palette = {
    UNPAID: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
    PAYMENT_INITIATED: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
    PAID: { color: '#22c55e', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.3)' },
    RELEASED: { color: '#22c55e', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.3)' },
  }[status] || { color: '#888', bg: 'rgba(255,255,255,0.04)', border: '#333' };

  let label = '';
  let body = '';
  if (isWinner) {
    if (status === 'UNPAID') { label = 'PAYMENT DUE'; body = `Pay ${formatRupees(auction.winning_amount)} to confirm your win.`; }
    else if (status === 'PAYMENT_INITIATED') { label = 'PAYMENT IN PROGRESS'; body = 'Finish or retry the payment to complete your win.'; }
    else if (status === 'PAID') { label = 'PAID'; body = 'Funds are held by CampusBid until the review window closes.'; }
    else if (status === 'RELEASED') { label = 'PAID & RELEASED'; body = 'Funds have been released to the seller.'; }
  } else if (isSeller) {
    if (status === 'UNPAID') { label = 'AWAITING PAYMENT'; body = 'The buyer has not paid yet.'; }
    else if (status === 'PAYMENT_INITIATED') { label = 'AWAITING PAYMENT'; body = 'The buyer has started a payment.'; }
    else if (status === 'PAID') { label = 'PAID — IN ESCROW'; body = `${formatRupees(auction.winning_amount)} received. Funds release after the review window.`; }
    else if (status === 'RELEASED') { label = 'FUNDS RELEASED'; body = `${formatRupees(auction.winning_amount)} has been released to you.`; }
  }

  return (
    <div style={{
      marginTop: '14px', padding: '14px 16px',
      background: palette.bg, border: `1px solid ${palette.border}`,
    }}>
      <div style={{
        fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px',
        letterSpacing: '0.18em', color: palette.color, marginBottom: '6px',
      }}>
        {label}
      </div>
      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#bbb', marginBottom: isWinner && (status === 'UNPAID' || status === 'PAYMENT_INITIATED') ? '12px' : 0 }}>
        {body}
      </div>
      {isWinner && (status === 'UNPAID' || status === 'PAYMENT_INITIATED') && (
        <Button onClick={handlePay} disabled={busy} fullWidth style={{ fontSize: '15px' }}>
          {busy ? 'OPENING CHECKOUT…' : `PAY ${formatRupees(auction.winning_amount)}`}
        </Button>
      )}
      {error && (
        <div style={{ marginTop: '8px', fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#ef4444' }}>
          {error}
        </div>
      )}
    </div>
  );
}

// ── Review CTA (winner ↔ seller after AWARDED, within unlock/lock window) ──
function ReviewSection({ auction, currentUserId, now, onSubmitted }) {
  const visible = auction.status === 'AWARDED' && auction.review_unlock_at && auction.review_lock_at;
  if (!visible) return null;
  const unlockMs = new Date(auction.review_unlock_at).getTime();
  const lockMs = new Date(auction.review_lock_at).getTime();
  const inWindow = now >= unlockMs && now <= lockMs;
  const isWinner = currentUserId === auction.winner_id;
  const isSeller = currentUserId === auction.seller_id;
  if (!isWinner && !isSeller) return null;
  const targetId = isWinner ? auction.seller_id : auction.winner_id;
  const targetLabel = isWinner ? 'seller' : 'winner';

  if (!inWindow) {
    return (
      <div style={panelStyle}>
        <SectionLabel>REVIEW</SectionLabel>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '8px' }}>
          {now < unlockMs
            ? `Reviews unlock ${formatTimer(auction.review_unlock_at, now)} from now.`
            : 'Review window closed.'}
        </div>
      </div>
    );
  }

  return (
    <ReviewForm
      auctionId={auction.id} revieweeId={targetId} targetLabel={targetLabel}
      onSubmitted={onSubmitted}
    />
  );
}

function ReviewForm({ auctionId, revieweeId, targetLabel, onSubmitted }) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async () => {
    setError('');
    setSubmitting(true);
    try {
      await api.post('/reviews', { auction_id: auctionId, reviewee_id: revieweeId, rating, comment });
      setDone(true);
      onSubmitted?.();
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to submit review.');
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div style={panelStyle}>
        <SectionLabel>REVIEW</SectionLabel>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#22c55e', marginTop: '8px' }}>
          Review submitted. Thank you.
        </div>
      </div>
    );
  }

  return (
    <div style={panelStyle}>
      <SectionLabel>LEAVE A REVIEW</SectionLabel>
      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#888', marginTop: '6px', marginBottom: '12px' }}>
        Rate the {targetLabel} for this transaction. Reviews are public.
      </div>
      {error && <ErrorBox text={error} />}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n} type="button" onClick={() => setRating(n)}
            style={{
              width: '36px', height: '36px',
              fontFamily: "'Bebas Neue', sans-serif", fontSize: '16px',
              color: n <= rating ? '#000' : '#666',
              background: n <= rating ? '#f5c842' : 'transparent',
              border: `1px solid ${n <= rating ? '#f5c842' : '#2a2a2a'}`,
              cursor: 'pointer',
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <textarea
        rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)}
        placeholder="Optional comment (max 500 chars)"
        style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.4 }}
      />
      <PrimaryButton onClick={submit} disabled={submitting} style={{ marginTop: '12px' }}>
        {submitting ? 'SUBMITTING...' : 'SUBMIT REVIEW'}
      </PrimaryButton>
    </div>
  );
}

// ── small atoms ──
const panelStyle = {
  background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '20px',
};
const inputStyle = {
  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
  fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '11px 14px',
  outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
};
function Label({ children }) {
  return (
    <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#666', marginBottom: '6px' }}>
      {children}
    </label>
  );
}
function SectionLabel({ children }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <div style={{ width: '12px', height: '3px', background: '#f5c842' }} />
      <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
        {children}
      </span>
    </div>
  );
}
function ErrorBox({ text }) {
  return (
    <div style={{
      background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
      padding: '10px 12px', marginBottom: '14px',
      fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444',
    }}>
      {text}
    </div>
  );
}
function PrimaryButton({ children, disabled, onClick, fluid, style, ...rest }) {
  return (
    <Button type="button" disabled={disabled} onClick={onClick} style={{ flex: fluid ? 1 : 'initial', ...(style || {}) }} {...rest}>
      {children}
    </Button>
  );
}
function SecondaryButton({ children, disabled, onClick, fluid, style }) {
  return (
    <Button type="button" variant="secondary" disabled={disabled} onClick={onClick} style={{ flex: fluid ? 1 : 'initial', ...(style || {}) }}>
      {children}
    </Button>
  );
}
function DangerButton({ children, disabled, onClick }) {
  return (
    <Button type="button" variant="danger" disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}
// ── Main page ──
export default function AuctionDetailPage() {
  const { auction_id } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const [auction, setAuction] = useState(null);
  const [myBids, setMyBids] = useState([]);
  const [rankSignal, setRankSignal] = useState(null);
  const [sellerBids, setSellerBids] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [bidError, setBidError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(''), 3500);
  }, []);

  // Single 1s tick for timers (no API call).
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const isSeller = !!(user && auction && user.id === auction.seller_id);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await api.get(`/auctions/${auction_id}`);
      setAuction(data.auction);
      setMyBids(Array.isArray(data.my_bids) ? data.my_bids : []);
      setRankSignal(data.rank_signal || null);
      setPageError('');
    } catch (err) {
      const status = err.response?.status;
      if (status === 404) setPageError('This auction does not exist.');
      else if (status === 403) setPageError('You do not have access to this auction.');
      else setPageError(err.response?.data?.detail || 'Failed to load auction.');
      setAuction(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [auction_id]);

  useEffect(() => { load(); }, [load]);

  // Re-fetch once auth resolves so the server returns payment_status for the winner.
  useEffect(() => {
    if (!authLoading && auction) load({ silent: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading]);

  // Seller-only: fetch all bids for activity panel.
  const loadSellerBids = useCallback(async () => {
    if (!isSeller) return;
    try {
      const { data } = await api.get(`/auctions/${auction_id}/seller/bids`);
      setSellerBids(Array.isArray(data) ? data : (data?.items || []));
    } catch {
      setSellerBids([]);
    }
  }, [auction_id, isSeller]);
  useEffect(() => { loadSellerBids(); }, [loadSellerBids, auction?.bid_count]);

  // Polling for live updates while ACTIVE / PUBLISHED.
  useEffect(() => {
    if (!auction) return;
    const live = ACTIVE_STATUSES.includes(auction.status) || auction.status === 'PUBLISHED';
    if (!live) return;
    const isDutch = auction.auction_type === 'dutch' && ACTIVE_STATUSES.includes(auction.status);
    const interval = isDutch ? 1500 : 4000;
    let cancelled = false;
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (cancelled) return;
      load({ silent: true });
    }, interval);
    return () => { cancelled = true; clearInterval(id); };
  }, [auction, load]);

  const handleBidSubmit = async ({ payload, error: clientError, onAfter }) => {
    setBidError('');
    if (clientError) { setBidError(clientError); return; }
    setSubmitting(true);
    try {
      await api.post(`/auctions/${auction.id}/bids`, payload);
      showToast(`Bid of ${formatRupees(payload.amount)} placed.`);
      onAfter?.();
      await load({ silent: true });
    } catch (err) {
      setBidError(err.response?.data?.detail || 'Failed to place bid.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDutchAccept = async () => {
    setBidError('');
    setSubmitting(true);
    try {
      await api.post(`/auctions/${auction.id}/dutch/accept`);
      showToast('Purchase confirmed at the current price.');
      await load({ silent: true });
    } catch (err) {
      setBidError(err.response?.data?.detail || 'Failed to confirm purchase.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWatchToggle = async () => {
    if (!auction || !user) { navigate('/login'); return; }
    const watching = auction.is_watching ?? (auction.watchers || []).includes(user.id);
    setBusy(true);
    try {
      if (watching) {
        await api.delete(`/auctions/${auction.id}/watch`);
        showToast('Removed from watchlist.');
      } else {
        await api.post(`/auctions/${auction.id}/watch`);
        showToast('Added to watchlist.');
      }
      await load({ silent: true });
    } catch (err) {
      showToast(err.response?.data?.detail || 'Watchlist action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSellerAction = async (action, payload) => {
    if (!auction) return;
    setBusy(true);
    try {
      let newId = null;
      if (action === 'publish') await api.post(`/auctions/${auction.id}/publish`);
      else if (action === 'open') await api.post(`/auctions/${auction.id}/open`);
      else if (action === 'close') await api.post(`/auctions/${auction.id}/close`);
      else if (action === 'cancel') {
        if (!window.confirm('Cancel this auction? This cannot be undone.')) { setBusy(false); return; }
        await api.post(`/auctions/${auction.id}/cancel`);
      } else if (action === 'relist') {
        const { data } = await api.post(`/auctions/${auction.id}/relist`);
        newId = data?.id;
      } else if (action === 'edited') {
        // already saved by modal; payload is the updated auction
        if (payload) setAuction(payload);
        showToast('Saved.');
        return;
      }
      const map = {
        publish: 'Published.',
        open: 'Auction is now open.',
        close: 'Auction closed.',
        cancel: 'Auction cancelled.',
        relist: 'Relisted as a new draft.',
      };
      showToast(map[action] || 'Done.');
      if (action === 'relist' && newId) {
        navigate(`/auctions/${newId}`);
        return;
      }
      await load({ silent: true });
    } catch (err) {
      showToast(err.response?.data?.detail || `${action} failed.`);
    } finally {
      setBusy(false);
    }
  };

  const isWatching = useMemo(() => {
    if (!auction || !user) return false;
    if (typeof auction.is_watching === 'boolean') return auction.is_watching;
    return (auction.watchers || []).includes(user.id);
  }, [auction, user]);

  // ── render ──
  if (loading) {
    return (
      <Layout title="Auction">
        <div style={{ padding: '60px 40px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
          Loading auction...
        </div>
      </Layout>
    );
  }

  if (pageError) {
    return (
      <Layout title="Auction">
        <div style={{ padding: '60px 40px', textAlign: 'center' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px', color: '#1f1f1f', marginBottom: '10px' }}>
            {pageError}
          </div>
          <Button onClick={() => navigate('/auctions')} style={{ marginTop: '16px', fontSize: '14px', padding: '12px 24px' }}>
            BACK TO LIVE AUCTIONS
          </Button>
        </div>
      </Layout>
    );
  }

  if (!auction) return null;

  const status = auction.status;
  const live = ACTIVE_STATUSES.includes(status);
  const startsInFuture = status === 'PUBLISHED' && auction.start_time && new Date(auction.start_time).getTime() > now;
  const rawCloseTimer = live && auction.end_time ? formatTimer(auction.end_time, now) : null;
  // Don't surface 'ENDED' on an active auction whose backend close is still
  // pending; surface 'CLOSING' so it's not misleading next to a live bid CTA.
  const closeTimer = rawCloseTimer === 'ENDED' ? 'CLOSING' : rawCloseTimer;
  const formatBadge = FORMAT_LABEL[auction.auction_type] || (auction.auction_type || '').toUpperCase();

  return (
    <Layout title={auction.title}>
      {/* Anti-snipe banner */}
      <AntiSnipeBanner auction={auction} now={now} />

      <div style={{ padding: '24px 40px 40px', maxWidth: '1280px' }}>
        {/* Breadcrumb */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.16em' }}>
            <Link to="/auctions" style={{ color: '#f5c842', textDecoration: 'none' }}>AUCTIONS</Link>
            <span style={{ color: '#444' }}>›</span>
            {auction.category && <span style={{ color: '#888' }}>{auction.category.toUpperCase()}</span>}
            <span style={{ color: '#444' }}>›</span>
            <span style={{ color: '#666' }}>LOT #{(auction.code || '').toUpperCase()}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <StatusBadge status={status} />
            {!isSeller && (
              <Button
                type="button" disabled={busy} onClick={handleWatchToggle}
                variant={isWatching ? 'primary' : 'secondary'}
                size="sm"
                style={{ fontSize: '11px', padding: '6px 12px' }}
              >
                {isWatching ? 'WATCHING' : 'ADD TO WATCHLIST'}
              </Button>
            )}
            {closeTimer && (
              <span style={{
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.05em', color: '#fff',
                background: '#0d0d0d', border: '1px solid #2a2a2a', padding: '6px 12px',
              }}>
                {closeTimer}
              </span>
            )}
          </div>
        </div>

        {/* Hero + Bid panel */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 380px', gap: '32px', alignItems: 'flex-start' }}>
          <div>
            <Hero auction={auction} />
            {auction.description && (
              <div style={{ marginTop: '24px', fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#bbb', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {auction.description}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Title block */}
            <div>
              <div style={{
                display: 'inline-block',
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em',
                color: '#f5c842', background: 'transparent', border: '1px solid #f5c842', padding: '3px 10px', marginBottom: '12px',
              }}>
                {formatBadge} AUCTION
              </div>
              <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px', letterSpacing: '0.04em', color: '#fff', margin: 0, lineHeight: 1.05 }}>
                {auction.title}
              </h1>
              {auction.condition && (
                <div style={{ marginTop: '6px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
                  Condition: {auction.condition.replace('_', ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                </div>
              )}
            </div>

            {/* Bid panel — variant per auction_type */}
            <div style={panelStyle}>
              {startsInFuture ? (
                <div>
                  <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#888', marginBottom: '8px' }}>
                    OPENS IN
                  </div>
                  <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px', color: '#f5c842' }}>
                    {formatTimer(auction.start_time, now)}
                  </div>
                  <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '6px' }}>
                    Starting price {formatRupees(auction.starting_price, { decimals: 0 })}.
                  </div>
                </div>
              ) : status === 'DRAFT' ? (
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888' }}>
                  Draft — not yet published.
                </div>
              ) : status === 'AWARDED' ? (
                <div>
                  <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#22c55e', marginBottom: '6px' }}>
                    AWARDED
                  </div>
                  <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px', color: '#f5c842' }}>
                    {formatRupees(auction.winning_amount)}
                  </div>
                  <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '6px' }}>
                    Closed {auction.closed_at ? relativeTime(auction.closed_at, now) : 'recently'}.
                  </div>
                  {!authLoading && (
                    <PaymentBlock
                      auction={auction}
                      currentUserId={user?.id}
                      onPaid={() => load({ silent: true })}
                    />
                  )}
                </div>
              ) : ['FAILED', 'CANCELLED', 'ARCHIVED'].includes(status) ? (
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888' }}>
                  This auction is {status.toLowerCase()}.
                </div>
              ) : isSeller ? (
                /* Seller preview: read-only bid panel summary */
                <div>
                  <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#888', marginBottom: '6px' }}>
                    {auction.auction_type === 'reverse' ? 'CURRENT LOWEST BID' : auction.auction_type === 'dutch' ? 'CURRENT PRICE' : 'CURRENT BID'}
                  </div>
                  <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '40px', color: '#f5c842' }}>
                    {auction.auction_type === 'sealed_bid' && ACTIVE_STATUSES.includes(status)
                      ? formatRupees(auction.starting_price)
                      : formatRupees(auction.current_price ?? auction.starting_price)}
                  </div>
                  <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '6px' }}>
                    Sellers cannot bid on their own auction. Use the controls below to manage.
                  </div>
                </div>
              ) : auction.auction_type === 'forward' ? (
                <ForwardBidPanel
                  auction={auction} myBids={myBids} rankSignal={rankSignal}
                  onSubmit={handleBidSubmit} submitting={submitting} error={bidError}
                />
              ) : auction.auction_type === 'reverse' ? (
                <ReverseBidPanel
                  auction={auction} myBids={myBids} rankSignal={rankSignal}
                  onSubmit={handleBidSubmit} submitting={submitting} error={bidError}
                />
              ) : auction.auction_type === 'sealed_bid' ? (
                <SealedBidPanel
                  auction={auction} myBids={myBids}
                  onSubmit={handleBidSubmit} submitting={submitting} error={bidError}
                />
              ) : auction.auction_type === 'dutch' ? (
                <DutchBidPanel
                  auction={auction} now={now}
                  onAccept={handleDutchAccept} submitting={submitting} error={bidError}
                />
              ) : null}
            </div>

            {/* Activity */}
            <ActivityPanel
              auction={auction} myBids={myBids} sellerBids={sellerBids}
              isSeller={isSeller} now={now}
            />

            {/* Review CTA (winner / seller after AWARDED) */}
            <ReviewSection
              auction={auction} currentUserId={user?.id} now={now}
              onSubmitted={() => load({ silent: true })}
            />
          </div>
        </div>

        {/* Specifications full-width */}
        <div style={{ marginTop: '32px' }}>
          <SpecsPanel auction={auction} />
        </div>

        {/* Seller controls */}
        {isSeller && (
          <div style={{ marginTop: '20px' }}>
            <SellerPanel auction={auction} onAction={handleSellerAction} busy={busy} />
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
