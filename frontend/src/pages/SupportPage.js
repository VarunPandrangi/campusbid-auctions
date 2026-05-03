import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';

const STATUS_STYLE = {
  OPEN: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
  RESOLVED: { color: '#22c55e', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.3)' },
  DISMISSED: { color: '#888', bg: 'rgba(255,255,255,0.04)', border: '#333' },
  ACTION_TAKEN: { color: '#60a5fa', bg: 'rgba(96,165,250,0.08)', border: 'rgba(96,165,250,0.3)' },
};

const CATEGORIES = [
  { id: 'non_completion', label: 'Transaction not completed' },
  { id: 'item_misrepresented', label: 'Item not as described' },
  { id: 'communication', label: 'Unresponsive counterparty' },
  { id: 'payment', label: 'Payment / handover dispute' },
  { id: 'conduct', label: 'Inappropriate conduct' },
  { id: 'other', label: 'Other' },
];

function formatRupees(amount) {
  if (amount == null || isNaN(Number(amount))) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function relativeTime(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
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

const inputStyle = {
  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
  fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '11px 14px',
  outline: 'none', boxSizing: 'border-box',
};

function Label({ children }) {
  return (
    <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#666', marginBottom: '6px' }}>
      {children}
    </label>
  );
}

function PrimaryButton({ children, disabled, onClick, fluid, style }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '13px', letterSpacing: '0.12em',
        color: '#000', background: disabled ? '#555' : '#f5c842', border: 'none',
        padding: '10px 18px', cursor: disabled ? 'not-allowed' : 'pointer',
        flex: fluid ? 1 : 'initial', ...(style || {}),
      }}
    >
      {children}
    </button>
  );
}

function SecondaryButton({ children, disabled, onClick, fluid }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '13px', letterSpacing: '0.12em',
        color: '#fff', background: 'transparent', border: '1px solid #2a2a2a',
        padding: '10px 18px', cursor: disabled ? 'not-allowed' : 'pointer',
        flex: fluid ? 1 : 'initial',
      }}
    >
      {children}
    </button>
  );
}

function ErrorBox({ text }) {
  if (!text) return null;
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

function StatusBadge({ status }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.OPEN;
  return (
    <span style={{
      display: 'inline-block', padding: '3px 10px',
      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
      letterSpacing: '0.2em', color: s.color, background: s.bg, border: `1px solid ${s.border}`,
    }}>
      {(status || '').replace('_', ' ')}
    </span>
  );
}

// ── Create dispute modal ──
function CreateDisputeModal({ onClose, onCreated }) {
  const [eligible, setEligible] = useState([]);
  const [loading, setLoading] = useState(true);
  const [auctionId, setAuctionId] = useState('');
  const [category, setCategory] = useState('non_completion');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/users/me/history');
        const wonRows = (data?.won || []).map((a) => ({ ...a, role: 'winner' }));
        const sellerRows = (data?.selling || [])
          .filter((a) => ['AWARDED', 'ARCHIVED'].includes(a.status))
          .map((a) => ({ ...a, role: 'seller' }));
        const all = [...wonRows, ...sellerRows];
        // Filter by review_lock_at window — only auctions still within the dispute window.
        const now = Date.now();
        const inWindow = all.filter((a) => {
          if (!a.review_lock_at) return true;
          return new Date(a.review_lock_at).getTime() > now;
        });
        setEligible(inWindow);
        if (inWindow.length === 1) setAuctionId(inWindow[0].id);
      } catch (err) {
        setError(err.response?.data?.detail || 'Failed to load eligible auctions.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const submit = async () => {
    setError('');
    if (!auctionId) { setError('Please select an auction.'); return; }
    if (!details.trim()) { setError('Please describe the issue.'); return; }
    setSubmitting(true);
    try {
      const { data } = await api.post(`/auctions/${auctionId}/disputes`, { category, details: details.trim() });
      onCreated(data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to file dispute.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px',
    }} onClick={onClose}>
      <div
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth: '560px', width: '100%', maxHeight: '85vh', overflow: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.04em', color: '#fff' }}>
            REPORT AN ISSUE
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
            Open a dispute on an awarded auction within 30 days of close.
          </div>
        </div>
        <div style={{ padding: '20px 24px' }}>
          <ErrorBox text={error} />

          {loading ? (
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
              Loading eligible auctions...
            </div>
          ) : eligible.length === 0 ? (
            <div style={{ background: '#0a0a0a', border: '1px dashed #1f1f1f', padding: '24px', textAlign: 'center' }}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', color: '#1f1f1f', marginBottom: '8px' }}>
                NO ELIGIBLE AUCTIONS
              </div>
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
                Disputes can be opened on auctions you sold or won, within 30 days of close.
              </div>
            </div>
          ) : (
            <>
              <Label>Select auction</Label>
              <div style={{ maxHeight: '180px', overflow: 'auto', border: '1px solid #1a1a1a', marginBottom: '14px' }}>
                {eligible.map((a) => {
                  const selected = auctionId === a.id;
                  return (
                    <button
                      key={a.id} type="button" onClick={() => setAuctionId(a.id)}
                      style={{
                        display: 'block', width: '100%', textAlign: 'left',
                        padding: '10px 14px',
                        background: selected ? 'rgba(245,200,66,0.08)' : 'transparent',
                        border: 'none', borderBottom: '1px solid #1a1a1a',
                        borderLeft: `3px solid ${selected ? '#f5c842' : 'transparent'}`,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center' }}>
                        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {a.title}
                        </span>
                        <span style={{
                          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px',
                          letterSpacing: '0.18em', color: a.role === 'winner' ? '#f5c842' : '#60a5fa',
                          flexShrink: 0,
                        }}>
                          {a.role === 'winner' ? 'AS BUYER' : 'AS SELLER'}
                        </span>
                      </div>
                      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666', marginTop: '2px' }}>
                        {a.winning_amount != null && <>{formatRupees(a.winning_amount)} · </>}
                        Closed {relativeTime(a.closed_at)}
                      </div>
                    </button>
                  );
                })}
              </div>

              <Label>Category</Label>
              <select
                value={category} onChange={(e) => setCategory(e.target.value)}
                style={{ ...inputStyle, cursor: 'pointer', marginBottom: '14px' }}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id} style={{ background: '#111' }}>{c.label}</option>
                ))}
              </select>

              <Label>What happened?</Label>
              <textarea
                rows={5} maxLength={1000}
                value={details} onChange={(e) => setDetails(e.target.value)}
                placeholder="Describe the issue. Stick to facts; an admin will read this."
                style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
              />
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#444', marginTop: '4px', textAlign: 'right' }}>
                {details.length} / 1000
              </div>
            </>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
            <SecondaryButton onClick={onClose} disabled={submitting} fluid>CANCEL</SecondaryButton>
            <PrimaryButton onClick={submit} disabled={submitting || eligible.length === 0} fluid>
              {submitting ? 'FILING...' : 'FILE DISPUTE'}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Dispute row ──
function DisputeRow({ dispute, currentUserId, onView }) {
  const role = dispute.reporter_id === currentUserId
    ? 'You reported'
    : dispute.seller_id === currentUserId
      ? 'Reported on your sale'
      : 'Reported on auction you won';
  const cat = CATEGORIES.find((c) => c.id === dispute.category);
  return (
    <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '16px 18px', marginBottom: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <StatusBadge status={dispute.status} />
          <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.16em', color: '#888' }}>
            {role}
          </span>
        </div>
        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#555' }}>
          {relativeTime(dispute.created_at)}
        </span>
      </div>

      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '17px', color: '#fff', letterSpacing: '0.03em', marginBottom: '4px' }}>
        {cat?.label || dispute.category}
      </div>
      {dispute.details && (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#bbb', lineHeight: 1.5, marginBottom: '8px', whiteSpace: 'pre-wrap' }}>
          {dispute.details}
        </div>
      )}
      {dispute.resolution && (
        <div style={{
          background: '#0a0a0a', border: '1px solid #1a1a1a',
          padding: '10px 12px', marginTop: '10px',
        }}>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#22c55e', marginBottom: '4px' }}>
            ADMIN RESOLUTION
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ccc', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
            {dispute.resolution}
          </div>
        </div>
      )}

      <div style={{ marginTop: '10px' }}>
        <button
          type="button" onClick={() => onView(dispute)}
          style={{
            background: 'transparent', border: 'none', padding: 0,
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px',
            letterSpacing: '0.18em', color: '#888', cursor: 'pointer',
          }}
        >
          VIEW AUCTION →
        </button>
      </div>
    </div>
  );
}

// ── Main ──
export default function SupportPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [disputes, setDisputes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [filter, setFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(''), 3500);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/users/me/disputes');
      setDisputes(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load disputes.');
      setDisputes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => ({
    all: disputes.length,
    open: disputes.filter((d) => d.status === 'OPEN').length,
    resolved: disputes.filter((d) => ['RESOLVED', 'DISMISSED', 'ACTION_TAKEN'].includes(d.status)).length,
  }), [disputes]);

  const filtered = useMemo(() => {
    if (filter === 'open') return disputes.filter((d) => d.status === 'OPEN');
    if (filter === 'resolved') return disputes.filter((d) => ['RESOLVED', 'DISMISSED', 'ACTION_TAKEN'].includes(d.status));
    return disputes;
  }, [disputes, filter]);

  const tabs = [
    { id: 'all', label: 'ALL', count: counts.all },
    { id: 'open', label: 'OPEN', count: counts.open },
    { id: 'resolved', label: 'RESOLVED', count: counts.resolved },
  ];

  return (
    <Layout title="Support">
      <div style={{ padding: '32px 40px', maxWidth: '900px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
              SUPPORT
            </div>
            <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '36px', letterSpacing: '0.04em', color: '#fff', margin: '4px 0 0' }}>
              DISPUTES & HELP
            </h1>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginTop: '4px' }}>
              File a dispute on an awarded auction or track ones you\u2019ve already opened.
            </div>
          </div>
          <PrimaryButton onClick={() => setCreating(true)} style={{ fontSize: '14px', padding: '12px 22px' }}>
            + REPORT AN ISSUE
          </PrimaryButton>
        </div>

        {/* Help box */}
        <div style={{
          background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '16px 20px', marginBottom: '24px',
        }}>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842', marginBottom: '6px' }}>
            HOW DISPUTES WORK
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#bbb', lineHeight: 1.6 }}>
            Disputes can only be opened on auctions you <strong>sold</strong> or <strong>won</strong>, and only within
            the 30‑day window after close. A platform admin reviews each report and posts a resolution. Both parties
            and the platform admin team are notified at every step.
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
            Loading disputes...
          </div>
        ) : pageError ? (
          <ErrorBox text={pageError} />
        ) : filtered.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', border: '1px dashed #1f1f1f' }}>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: '#1f1f1f', marginBottom: '6px' }}>
              {filter === 'open' ? 'No open disputes' : filter === 'resolved' ? 'No resolved disputes yet' : 'No disputes yet'}
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginBottom: '20px' }}>
              {filter === 'all'
                ? 'When something goes wrong, file a dispute and an admin will step in.'
                : 'Switch tabs to see other disputes.'}
            </div>
            {filter === 'all' && (
              <PrimaryButton onClick={() => setCreating(true)}>+ REPORT AN ISSUE</PrimaryButton>
            )}
          </div>
        ) : (
          filtered.map((d) => (
            <DisputeRow
              key={d.id}
              dispute={d}
              currentUserId={user?.id}
              onView={(x) => x.auction_id && navigate(`/auctions/${x.auction_id}`)}
            />
          ))
        )}
      </div>

      {creating && (
        <CreateDisputeModal
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); showToast('Dispute filed. Admin will review.'); load(); }}
        />
      )}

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
