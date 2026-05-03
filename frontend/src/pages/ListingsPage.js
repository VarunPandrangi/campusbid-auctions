import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import api from '../lib/api';

// ── constants ──
const FORMAT_LABEL = {
  forward: 'FORWARD',
  reverse: 'REVERSE',
  sealed_bid: 'SEALED',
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

const TAB_FILTERS = {
  all: () => true,
  active: (a) => ['PUBLISHED', 'OPEN', 'EXTENDED'].includes(a.status),
  drafts: (a) => a.status === 'DRAFT',
  closed: (a) => ['AWARDED', 'FAILED', 'CANCELLED', 'ARCHIVED'].includes(a.status),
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

// ── small atoms ──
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

const inputStyle = {
  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
  fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '11px 14px',
  outline: 'none', boxSizing: 'border-box',
};

function PrimaryButton({ children, disabled, onClick, style, fluid }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '12px', letterSpacing: '0.12em',
        color: '#000', background: disabled ? '#555' : '#f5c842',
        border: 'none', padding: '8px 14px', cursor: disabled ? 'not-allowed' : 'pointer',
        flex: fluid ? 1 : 'initial',
        ...(style || {}),
      }}
    >
      {children}
    </button>
  );
}
function SecondaryButton({ children, disabled, onClick, fluid, style }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '12px', letterSpacing: '0.12em',
        color: '#fff', background: 'transparent', border: '1px solid #2a2a2a',
        padding: '8px 14px', cursor: disabled ? 'not-allowed' : 'pointer',
        flex: fluid ? 1 : 'initial',
        ...(style || {}),
      }}
    >
      {children}
    </button>
  );
}
function DangerButton({ children, disabled, onClick }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize: '12px', letterSpacing: '0.12em',
        color: '#ef4444', background: 'transparent', border: '1px solid rgba(239,68,68,0.4)',
        padding: '8px 14px', cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {children}
    </button>
  );
}
function GhostButton({ children, disabled, onClick }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
        letterSpacing: '0.18em', color: '#888', background: 'transparent',
        border: '1px solid #2a2a2a', padding: '6px 10px', cursor: 'pointer',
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

// ── Listing card ──
function ListingCard({ auction, now, busy, onAction, onView }) {
  const cover = (auction.photos && auction.photos[0]) || null;
  const status = auction.status;
  const cfg = STATUS_STYLE[status] || STATUS_STYLE.DRAFT;
  const isPrivate = auction.visibility === 'private';
  const live = ACTIVE_STATUSES.includes(status);
  const startsInFuture = status === 'PUBLISHED' && auction.start_time && new Date(auction.start_time).getTime() > now;
  const closeTimer = live && auction.end_time ? formatTimer(auction.end_time, now) : null;
  const startTimer = startsInFuture ? formatTimer(auction.start_time, now) : null;

  const can = (s) => s.includes(status);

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

  return (
    <div style={{
      background: '#111', border: `1px solid ${cfg.border}`, marginBottom: '12px',
    }}>
      {/* Top status bar */}
      <div style={{
        background: cfg.bg, borderBottom: `1px solid ${cfg.border}`,
        padding: '8px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: '12px', flexWrap: 'wrap',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <StatusBadge status={status} />
          <span style={{
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
            letterSpacing: '0.18em', color: '#888',
          }}>
            {FORMAT_LABEL[auction.auction_type] || (auction.auction_type || '').toUpperCase()}
          </span>
          {isPrivate && (
            <span style={{
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
              letterSpacing: '0.18em', color: '#f5c842',
              padding: '2px 8px', border: '1px solid rgba(245,200,66,0.3)',
            }}>
              PRIVATE
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {closeTimer && (
            <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '15px', color: cfg.color, letterSpacing: '0.04em' }}>
              {closeTimer}
            </span>
          )}
          {startTimer && (
            <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#888' }}>
              opens in {startTimer}
            </span>
          )}
          {!closeTimer && !startTimer && auction.closed_at && (
            <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
              closed {relativeTime(auction.closed_at, now)}
            </span>
          )}
          {!closeTimer && !startTimer && !auction.closed_at && auction.created_at && (
            <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
              created {relativeTime(auction.created_at, now)}
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '20px', padding: '20px' }}>
        <div style={{ width: '120px', height: '120px', background: '#0a0a0a', border: '1px solid #1a1a1a', overflow: 'hidden' }}>
          {cover ? (
            <img src={cover} alt={auction.title}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          ) : (
            <div style={{
              width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: "'Bebas Neue', sans-serif", fontSize: '12px', color: '#222', letterSpacing: '0.06em', textAlign: 'center', padding: '8px',
            }}>
              {(auction.title || '').slice(0, 30)}
            </div>
          )}
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '20px', marginBottom: '8px' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', color: '#fff', letterSpacing: '0.03em', lineHeight: 1.15 }}>
                {auction.title}
              </div>
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '4px' }}>
                {auction.category && <>{auction.category.toUpperCase()} · </>}
                Code <span style={{ color: '#888', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{auction.code}</span>
                <button
                  type="button" onClick={() => copy(auction.code, 'code')}
                  style={{
                    background: 'transparent', border: 'none', color: copied === 'code' ? '#22c55e' : '#666',
                    cursor: 'pointer', padding: '0 6px',
                    fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em',
                  }}
                >
                  {copied === 'code' ? 'COPIED' : 'COPY'}
                </button>
              </div>
            </div>
          </div>

          {/* Stats */}
          <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', margin: '12px 0' }}>
            <Stat label={auction.auction_type === 'reverse' ? 'CURRENT LOW' : 'CURRENT'} value={formatRupees(auction.current_price ?? auction.starting_price, { decimals: 0 })} />
            <Stat label="BIDS" value={auction.bid_count != null ? auction.bid_count : '—'} />
            <Stat label="WATCHERS" value={(auction.watchers || []).length} />
            <Stat label="EXTENSIONS" value={`${auction.extension_count || 0}/${auction.max_extensions || 10}`} />
            {isPrivate && <Stat label="JOINED" value={(auction.joined_user_ids || []).length} />}
          </div>

          {/* Status-specific notes */}
          {status === 'AWARDED' && (
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#22c55e', marginBottom: '8px' }}>
              Awarded at {formatRupees(auction.winning_amount)}.
            </div>
          )}
          {status === 'FAILED' && (
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#ef4444', marginBottom: '8px' }}>
              {auction.failure_reason || 'No qualifying bids'}
              {auction.reserve_gap != null && ` · gap ${formatRupees(auction.reserve_gap)}`}
            </div>
          )}

          {/* Actions */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
            <SecondaryButton onClick={() => onView(auction)}>VIEW</SecondaryButton>
            {can(['DRAFT']) && (
              <PrimaryButton disabled={busy} onClick={() => onAction('publish', auction)}>PUBLISH</PrimaryButton>
            )}
            {can(['PUBLISHED']) && (
              <PrimaryButton disabled={busy} onClick={() => onAction('open', auction)}>OPEN NOW</PrimaryButton>
            )}
            {can(['OPEN', 'EXTENDED']) && (
              <SecondaryButton disabled={busy} onClick={() => onAction('close', auction)}>CLOSE EARLY</SecondaryButton>
            )}
            {can(['DRAFT', 'PUBLISHED', 'OPEN', 'EXTENDED']) && (
              <SecondaryButton disabled={busy} onClick={() => onAction('edit', auction)}>EDIT</SecondaryButton>
            )}
            {isPrivate && can(['DRAFT', 'PUBLISHED']) && (
              <SecondaryButton disabled={busy} onClick={() => onAction('invite', auction)}>INVITE</SecondaryButton>
            )}
            {isPrivate && can(['DRAFT', 'PUBLISHED', 'OPEN', 'EXTENDED']) && (
              <GhostButton disabled={busy} onClick={() => onAction('share', auction)}>
                {copied === 'share-' + auction.id ? 'LINK COPIED' : 'GET SHARE LINK'}
              </GhostButton>
            )}
            {can(['DRAFT', 'PUBLISHED', 'OPEN', 'EXTENDED']) && (
              <DangerButton disabled={busy} onClick={() => onAction('cancel', auction)}>CANCEL</DangerButton>
            )}
            {can(['FAILED', 'CANCELLED']) && (
              <PrimaryButton disabled={busy} onClick={() => onAction('relist', auction)}>RELIST</PrimaryButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#555' }}>
        {label}
      </div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '18px', color: '#fff', marginTop: '2px', letterSpacing: '0.03em' }}>
        {value}
      </div>
    </div>
  );
}

// ── Modals ──
function EditAuctionModal({ auction, onClose, onSaved }) {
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
          <ErrorBox text={error} />
          {allowedAll && (
            <div style={{ marginBottom: '14px' }}>
              <Label>Title</Label>
              <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={inputStyle} />
            </div>
          )}
          <div style={{ marginBottom: '14px' }}>
            <Label>Description</Label>
            <textarea
              rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
              style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
            />
          </div>
          {allowedAll && (
            <div style={{ marginBottom: '14px' }}>
              <Label>Condition</Label>
              <select value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })} style={{ ...inputStyle, cursor: 'pointer' }}>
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

function InviteModal({ auction, onClose, onSent }) {
  const [invitee, setInvitee] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const invitees = Array.isArray(auction.invitees) ? auction.invitees : [];

  const submit = async () => {
    setError('');
    if (!invitee.trim()) { setError('Enter an email or display name.'); return; }
    setSubmitting(true);
    try {
      await api.post(`/auctions/${auction.id}/invites`, { invitee: invitee.trim() });
      setInvitee('');
      onSent();
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to send invite.');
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
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth: '520px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.04em', color: '#fff' }}>
            INVITE BIDDERS
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
            Private auction — invitees can join with the auction code or share link too.
          </div>
        </div>
        <div style={{ padding: '20px 24px' }}>
          <ErrorBox text={error} />
          <Label>Email or display name</Label>
          <div style={{ display: 'flex', gap: '0' }}>
            <input
              type="text" value={invitee} onChange={(e) => setInvitee(e.target.value)}
              placeholder="user@example.com or @username"
              style={{ ...inputStyle, flex: 1 }}
              onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
            />
            <PrimaryButton onClick={submit} disabled={submitting} style={{ padding: '0 18px' }}>
              {submitting ? 'SENDING...' : 'SEND'}
            </PrimaryButton>
          </div>

          {invitees.length > 0 && (
            <div style={{ marginTop: '20px' }}>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#666', marginBottom: '8px' }}>
                EXISTING INVITES ({invitees.length})
              </div>
              <div style={{ maxHeight: '200px', overflow: 'auto', border: '1px solid #1a1a1a' }}>
                {invitees.map((inv, i) => (
                  <div key={inv.id || i} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '10px 14px', borderBottom: i === invitees.length - 1 ? 'none' : '1px solid #1a1a1a',
                    background: '#0a0a0a',
                  }}>
                    <div>
                      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#fff' }}>
                        {inv.invitee}
                      </div>
                      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666' }}>
                        {inv.created_at ? new Date(inv.created_at).toLocaleString() : ''}
                      </div>
                    </div>
                    <span style={{
                      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em',
                      color: inv.status === 'Accepted' ? '#22c55e' : inv.status === 'Declined' ? '#ef4444' : '#f5c842',
                      padding: '2px 8px', border: '1px solid currentColor', opacity: 0.85,
                    }}>
                      {(inv.status || 'pending').toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ marginTop: '16px' }}>
            <SecondaryButton onClick={onClose} fluid>DONE</SecondaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function Label({ children }) {
  return (
    <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#666', marginBottom: '6px' }}>
      {children}
    </label>
  );
}

// ── Main ──
export default function ListingsPage() {
  const navigate = useNavigate();
  const [auctions, setAuctions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [tab, setTab] = useState('all');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [now, setNow] = useState(Date.now());
  const [editing, setEditing] = useState(null);
  const [inviting, setInviting] = useState(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(''), 3500);
  }, []);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await api.get('/auctions/mine/list');
      const list = Array.isArray(data) ? data : (data?.items || []);
      setAuctions(list);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load your listings.');
      setAuctions([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Light polling so timers / extension counts stay reasonably fresh.
  useEffect(() => {
    const hasLive = auctions.some((a) => ACTIVE_STATUSES.includes(a.status));
    if (!hasLive) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      load({ silent: true });
    }, 10_000);
    return () => clearInterval(id);
  }, [auctions, load]);

  const counts = useMemo(() => ({
    all: auctions.length,
    active: auctions.filter(TAB_FILTERS.active).length,
    drafts: auctions.filter(TAB_FILTERS.drafts).length,
    closed: auctions.filter(TAB_FILTERS.closed).length,
  }), [auctions]);

  const filtered = useMemo(
    () => auctions.filter(TAB_FILTERS[tab] || TAB_FILTERS.all),
    [auctions, tab],
  );

  const tabs = [
    { id: 'all', label: 'ALL', count: counts.all },
    { id: 'active', label: 'ACTIVE', count: counts.active },
    { id: 'drafts', label: 'DRAFTS', count: counts.drafts },
    { id: 'closed', label: 'CLOSED', count: counts.closed },
  ];

  const handleView = (a) => navigate(`/auctions/${a.id}`);

  const handleAction = async (action, a) => {
    if (!a) return;
    if (action === 'edit') { setEditing(a); return; }
    if (action === 'invite') { setInviting(a); return; }
    if (action === 'share') {
      try {
        const { data } = await api.get(`/auctions/${a.id}/share-link`);
        const link = data.share_url || (data.share_path ? `${window.location.origin}${data.share_path}` : '');
        if (link) {
          await navigator.clipboard.writeText(link);
          showToast('Share link copied to clipboard.');
        } else {
          showToast('No share link available.');
        }
      } catch (err) {
        showToast(err.response?.data?.detail || 'Failed to fetch share link.');
      }
      return;
    }

    setBusy(true);
    try {
      let newId = null;
      if (action === 'publish') await api.post(`/auctions/${a.id}/publish`);
      else if (action === 'open') await api.post(`/auctions/${a.id}/open`);
      else if (action === 'close') {
        if (!window.confirm('Close this auction now? Award is decided immediately.')) { setBusy(false); return; }
        await api.post(`/auctions/${a.id}/close`);
      } else if (action === 'cancel') {
        if (!window.confirm('Cancel this auction? This cannot be undone.')) { setBusy(false); return; }
        await api.post(`/auctions/${a.id}/cancel`);
      } else if (action === 'relist') {
        const { data } = await api.post(`/auctions/${a.id}/relist`);
        newId = data?.id;
      }
      const map = {
        publish: 'Published.',
        open: 'Auction is now open.',
        close: 'Auction closed.',
        cancel: 'Auction cancelled.',
        relist: 'Relisted as a new draft.',
      };
      showToast(map[action] || 'Done.');
      if (action === 'relist' && newId) { navigate(`/auctions/${newId}`); return; }
      await load({ silent: true });
    } catch (err) {
      showToast(err.response?.data?.detail || `${action} failed.`);
    } finally {
      setBusy(false);
    }
  };

  const handleEditSaved = (updated) => {
    setEditing(null);
    if (updated && updated.id) {
      setAuctions((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
    } else {
      load({ silent: true });
    }
    showToast('Saved.');
  };

  return (
    <Layout title="Your Listings">
      <div style={{ padding: '32px 40px', maxWidth: '1200px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
              SELLER DASHBOARD
            </div>
            <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '36px', letterSpacing: '0.04em', color: '#fff', margin: '4px 0 0' }}>
              YOUR LISTINGS
            </h1>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginTop: '4px' }}>
              Manage every auction you've created.
            </div>
          </div>
          <PrimaryButton onClick={() => navigate('/create')} style={{ fontSize: '14px', padding: '12px 22px' }}>
            + CREATE LISTING
          </PrimaryButton>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '24px', borderBottom: '1px solid #1a1a1a', marginBottom: '20px' }}>
          {tabs.map((t) => (
            <button
              key={t.id} onClick={() => setTab(t.id)}
              style={{
                background: 'transparent', border: 'none',
                padding: '12px 0', cursor: 'pointer',
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.18em',
                color: tab === t.id ? '#f5c842' : '#666',
                borderBottom: tab === t.id ? '2px solid #f5c842' : '2px solid transparent',
                marginBottom: '-1px',
              }}
            >
              {t.label} {t.count > 0 && <span style={{ color: tab === t.id ? '#f5c842' : '#444' }}>({t.count})</span>}
            </button>
          ))}
        </div>

        {/* Body */}
        {loading ? (
          <div style={{ padding: '40px 0', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
            Loading your listings...
          </div>
        ) : pageError ? (
          <ErrorBox text={pageError} />
        ) : filtered.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', border: '1px dashed #1f1f1f' }}>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: '#1f1f1f', marginBottom: '6px' }}>
              {tab === 'all' ? 'No listings yet' : `No ${tab === 'closed' ? 'closed' : tab} listings`}
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginBottom: '20px' }}>
              {tab === 'all' ? 'Create your first auction to start receiving bids.' : 'Switch tabs or create a new auction.'}
            </div>
            {tab === 'all' && (
              <PrimaryButton onClick={() => navigate('/create')}>+ CREATE YOUR FIRST LISTING</PrimaryButton>
            )}
          </div>
        ) : (
          <div>
            {filtered.map((a) => (
              <ListingCard
                key={a.id}
                auction={a}
                now={now}
                busy={busy}
                onAction={handleAction}
                onView={handleView}
              />
            ))}
          </div>
        )}
      </div>

      {editing && (
        <EditAuctionModal
          auction={editing}
          onClose={() => setEditing(null)}
          onSaved={handleEditSaved}
        />
      )}
      {inviting && (
        <InviteModal
          auction={inviting}
          onClose={() => { setInviting(null); load({ silent: true }); }}
          onSent={async () => { showToast('Invite sent.'); await load({ silent: true }); /* keep modal open with refreshed list */
            const { data } = await api.get('/auctions/mine/list').catch(() => ({ data: [] }));
            const list = Array.isArray(data) ? data : (data?.items || []);
            const fresh = list.find((x) => x.id === inviting.id);
            if (fresh) setInviting(fresh);
          }}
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
