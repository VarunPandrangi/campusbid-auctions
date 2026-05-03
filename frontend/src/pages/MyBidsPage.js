import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import Button from '../components/Button';
import api from '../lib/api';
import { payForAuction } from '../lib/payments';

const PAYMENT_STYLE = {
  UNPAID: { label: 'PAYMENT DUE', color: '#f5c842' },
  PAYMENT_INITIATED: { label: 'PAYMENT IN PROGRESS', color: '#f5c842' },
  PAID: { label: 'PAID — IN ESCROW', color: '#22c55e' },
  RELEASED: { label: 'PAID & RELEASED', color: '#22c55e' },
};

const STATUS_CONFIG = {
  active: { label: 'WINNING', color: '#22c55e', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.25)' },
  outbid: { label: 'OUTBID', color: '#ef4444', bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.25)' },
  ending: { label: 'ENDING SOON', color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.25)' },
  won: { label: 'WON', color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.25)' },
  lost: { label: 'LOST', color: '#555', bg: 'rgba(255,255,255,0.03)', border: '#222' },
};

function timeLeft(closesAt) {
  if (!closesAt) return null;
  const diff = new Date(closesAt) - Date.now();
  if (diff <= 0) return 'Ended';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (h > 24) return `${Math.floor(h / 24)}d left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
};

function getBidStatus(entry) {
  const { result, auction, bid } = entry;
  if (result === 'won') return 'won';
  if (result === 'lost') return 'lost';
  // active bid — check rank signal
  if (!auction) return 'active';
  const closesAt = auction.closes_at || auction.end_time;
  const isEnding = closesAt && (new Date(closesAt) - Date.now()) < 10 * 60 * 1000;
  if (isEnding) return 'ending';
  // check if user's bid matches current price for forward auctions
  if (auction.auction_type === 'reverse') {
    if (bid && auction.current_price && bid.amount <= auction.current_price) return 'active';
    return 'outbid';
  }
  if (bid && auction.current_price && bid.amount >= auction.current_price) return 'active';
  return 'outbid';
}

function BidCard({ entry, onIncrease, onBidAgain, onView, onPay, paying }) {
  const { bid, auction } = entry;
  const status = getBidStatus(entry);
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.active;
  const isActive = entry.result === 'active';
  const closesAt = auction?.closes_at || auction?.end_time;
  const remaining = closesAt ? timeLeft(closesAt) : null;

  const isWon = status === 'won';
  const paymentStatus = (auction?.payment_status || (isWon ? 'UNPAID' : null));
  const paymentCfg = paymentStatus ? PAYMENT_STYLE[paymentStatus] : null;
  const needsPayment = isWon && (paymentStatus === 'UNPAID' || paymentStatus === 'PAYMENT_INITIATED');

  return (
    <div style={{
      background: '#111', border: `1px solid ${cfg.border}`,
      marginBottom: '12px', overflow: 'hidden',
    }}>
      {/* Status bar */}
      <div style={{ background: cfg.bg, borderBottom: `1px solid ${cfg.border}`, padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.15em', color: cfg.color }}>
          {cfg.label}
          {paymentCfg && (
            <>
              <span style={{ color: '#333', margin: '0 10px' }}>·</span>
              <span style={{ color: paymentCfg.color }}>{paymentCfg.label}</span>
            </>
          )}
        </span>
        {remaining && (
          <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#888' }}>{remaining}</span>
        )}
      </div>

      <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.05em', color: '#fff', marginBottom: '4px' }}>
            {auction?.title || 'Unknown Auction'}
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#777', marginBottom: '10px' }}>
            {auction?.auction_type?.toUpperCase() || 'FORWARD'} AUCTION
            {auction?.category && ` · ${auction.category.toUpperCase()}`}
          </div>
          <div style={{ display: 'flex', gap: '20px' }}>
            <div>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.12em', color: '#666', marginBottom: '2px' }}>YOUR BID</div>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', color: '#fff' }}>{bid?.amount != null ? `₹${bid.amount.toFixed(2)}` : '—'}</div>
            </div>
            {isWon && auction?.winning_amount != null ? (
              <div>
                <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.12em', color: '#666', marginBottom: '2px' }}>WINNING PRICE</div>
                <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', color: '#f5c842' }}>₹{Number(auction.winning_amount).toFixed(2)}</div>
              </div>
            ) : auction?.current_price != null && (
              <div>
                <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.12em', color: '#666', marginBottom: '2px' }}>CURRENT</div>
                <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', color: cfg.color }}>₹{auction.current_price.toFixed(2)}</div>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flexShrink: 0 }}>
          {isActive && status !== 'won' && status !== 'lost' && (
            <Button onClick={() => onIncrease(entry)} size="sm" style={{ fontSize: '13px', padding: '9px 18px' }}>
              INCREASE BID
            </Button>
          )}
          {(status === 'lost' || status === 'outbid') && (
            <Button onClick={() => onBidAgain(entry)} variant="secondary" size="sm" style={{ fontSize: '13px', padding: '9px 18px' }}>
              BID AGAIN
            </Button>
          )}
          {needsPayment && (
            <Button
              onClick={() => onPay(entry)}
              disabled={paying}
              size="sm"
              style={{ fontSize: '13px', padding: '9px 18px' }}
            >
              {paying ? 'OPENING…' : `PAY ₹${Number(auction?.winning_amount || 0).toFixed(0)}`}
            </Button>
          )}
          <Button onClick={() => onView?.(entry)} variant="ghost" size="sm" style={{ fontSize: '12px', justifyContent: 'flex-end' }}>
            VIEW AUCTION →
          </Button>
        </div>
      </div>
    </div>
  );
}

function IncreaseBidModal({ entry, onClose, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { auction } = entry;
  const inc = Number(auction?.increment_amount || 1);
  const minBid = auction?.current_price != null
    ? Number(auction.current_price) + inc
    : Number(entry.bid?.amount || 0) + inc;

  const placeBid = async (val) => {
    if (!val || val < minBid) { setError(`Minimum bid is ₹${minBid.toFixed(2)}`); return; }
    setError('');
    setLoading(true);
    try {
      await api.post(`/auctions/${auction.id}/bids`, { amount: val });
      onSubmit();
    } catch (err) {
      setError(err.response?.data?.detail || 'Bid failed. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    placeBid(parseFloat(amount));
  };

  const quickBid = (multiplier) => {
    const target = Math.max(minBid, Number(auction.current_price ?? 0) + inc * multiplier);
    placeBid(target);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#111', border: '1px solid #2a2a2a', width: '100%', maxWidth: '420px', padding: '32px' }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', letterSpacing: '0.06em', color: '#fff', marginBottom: '8px' }}>INCREASE BID</div>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#555', marginBottom: '20px' }}>
          {auction?.title} · Min ₹{minBid.toFixed(2)} · Increment ₹{inc.toFixed(0)}
        </div>
        {error && (
          <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '10px 14px', marginBottom: '16px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444' }}>
            {error}
          </div>
        )}

        {/* Quick-bid pills */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
          <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={() => quickBid(1)} style={{ flex: 1 }}>
            +₹{inc.toFixed(0)}
          </Button>
          <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={() => quickBid(5)} style={{ flex: 1 }}>
            +₹{(inc * 5).toFixed(0)}
          </Button>
        </div>

        <form onSubmit={handleSubmit}>
          <input
            type="number" step="1" min={minBid}
            value={amount} onChange={e => setAmount(e.target.value)}
            placeholder={`Custom amount ≥ ₹${minBid.toFixed(0)}`}
            style={{ width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff', fontFamily: "'Barlow', sans-serif", fontSize: '18px', padding: '12px 14px', outline: 'none', boxSizing: 'border-box', marginBottom: '16px' }}
            onFocus={e => e.target.style.borderColor = '#f5c842'}
            onBlur={e => e.target.style.borderColor = '#2a2a2a'}
            autoFocus
          />
          <div style={{ display: 'flex', gap: '12px' }}>
            <Button type="button" variant="ghost" onClick={onClose} style={{ flex: 1, color: '#888', border: '1px solid #333' }}>
              CANCEL
            </Button>
            <Button type="submit" disabled={loading} style={{ flex: 2 }}>
              {loading ? 'PLACING...' : 'PLACE CUSTOM BID'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function MyBidsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('active');
  const [modal, setModal] = useState(null);
  const [payingId, setPayingId] = useState(null);
  const [payError, setPayError] = useState('');

  const fetchData = async () => {
    try {
      const { data: res } = await api.get('/users/me/history');
      setData(res);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const handlePay = async (entry) => {
    if (!entry?.auction?.id) return;
    setPayError('');
    setPayingId(entry.auction.id);
    try {
      await payForAuction({ auctionId: entry.auction.id, onSuccess: fetchData });
    } catch (err) {
      if (err?.message && err.message !== 'Payment cancelled') {
        setPayError(err.message);
      }
    } finally {
      setPayingId(null);
    }
  };

  const allBids = data?.bid_history || [];
  const active = allBids.filter(e => e.result === 'active');
  const won = allBids.filter(e => e.result === 'won');
  const lost = allBids.filter(e => e.result === 'lost');

  const tabs = [
    { key: 'active', label: 'ACTIVE BIDS', count: active.length },
    { key: 'won', label: 'WON', count: won.length },
    { key: 'lost', label: 'LOST', count: lost.length },
  ];

  const displayed = tab === 'active' ? active : tab === 'won' ? won : lost;

  return (
    <Layout title="My Bids">
      <div style={{ padding: '32px 40px' }}>

        {/* Header */}
        <div style={{ marginBottom: '32px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <div style={{ width: '16px', height: '3px', background: '#f5c842' }} />
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.2em', color: '#f5c842', textTransform: 'uppercase' }}>Bidding Activity</span>
          </div>
          <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '42px', letterSpacing: '0.04em', color: '#fff', margin: 0 }}>MY BIDS</h1>
        </div>

        {/* Stats row */}
        {data && (
          <div style={{ display: 'flex', gap: '16px', marginBottom: '32px' }}>
            {[
              { label: 'ACTIVE', value: active.length, color: '#22c55e' },
              { label: 'WON', value: won.length, color: '#f5c842' },
              { label: 'LOST', value: lost.length, color: '#555' },
              { label: 'TOTAL BIDS', value: allBids.length, color: '#fff' },
            ].map(s => (
              <div key={s.label} style={{ flex: 1, background: '#111', border: '1px solid #1a1a1a', padding: '16px 20px' }}>
                <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '10px', letterSpacing: '0.15em', color: '#444', marginBottom: '4px' }}>{s.label}</div>
                <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: s.color }}>{s.value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid #1a1a1a', marginBottom: '24px' }}>
          {tabs.map(t => (
            <Button
              key={t.key}
              variant="ghost"
              size="sm"
              onClick={() => setTab(t.key)}
              style={{
                fontSize: '14px', borderRadius: 0,
                color: tab === t.key ? '#f5c842' : '#555',
                borderBottom: tab === t.key ? '2px solid #f5c842' : '2px solid transparent',
                padding: '10px 20px', marginBottom: '-1px',
              }}
            >
              {t.label} {t.count > 0 && `(${t.count})`}
            </Button>
          ))}
        </div>

        {/* Content */}
        {loading ? (
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#444', padding: '40px 0', textAlign: 'center' }}>Loading bids...</div>
        ) : displayed.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 0' }}>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px', color: '#1f1f1f', marginBottom: '12px' }}>NO {tab.toUpperCase()} BIDS</div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#444', marginBottom: '24px' }}>
              {tab === 'active' ? "You don't have any active bids right now." : `No ${tab} bids yet.`}
            </div>
            {tab === 'active' && (
              <Button onClick={() => navigate('/auctions')} style={{ padding: '12px 28px' }}>
                BROWSE AUCTIONS
              </Button>
            )}
          </div>
        ) : (
          <div>
            {payError && (
              <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '10px 14px', marginBottom: '16px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444' }}>
                {payError}
              </div>
            )}
            {displayed.map((entry, i) => (
              <BidCard
                key={`${entry.bid?.id || i}`}
                entry={entry}
                onIncrease={e => setModal({ type: 'increase', entry: e })}
                onBidAgain={e => navigate(`/auctions/${e.auction?.id}`)}
                onView={e => navigate(`/auctions/${e.auction?.id}`)}
                onPay={handlePay}
                paying={payingId === entry?.auction?.id}
              />
            ))}
          </div>
        )}
      </div>

      {modal?.type === 'increase' && (
        <IncreaseBidModal
          entry={modal.entry}
          onClose={() => setModal(null)}
          onSubmit={() => { setModal(null); fetchData(); }}
        />
      )}
    </Layout>
  );
}
