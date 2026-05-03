import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';

// ── shared atoms ──
const STATUS_STYLE = {
  DRAFT: { color: '#888', bg: 'rgba(255,255,255,0.05)', border: '#2a2a2a' },
  PUBLISHED: { color: '#60a5fa', bg: 'rgba(96,165,250,0.08)', border: 'rgba(96,165,250,0.3)' },
  OPEN: { color: '#22c55e', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.3)' },
  EXTENDED: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
  AWARDED: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
  FAILED: { color: '#ef4444', bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.3)' },
  CANCELLED: { color: '#888', bg: 'rgba(255,255,255,0.04)', border: '#333' },
  ARCHIVED: { color: '#555', bg: 'rgba(255,255,255,0.02)', border: '#222' },
  OPEN_DISPUTE: { color: '#f5c842', bg: 'rgba(245,200,66,0.08)', border: 'rgba(245,200,66,0.3)' },
  RESOLVED: { color: '#22c55e', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.3)' },
  DISMISSED: { color: '#888', bg: 'rgba(255,255,255,0.04)', border: '#333' },
  ACTION_TAKEN: { color: '#60a5fa', bg: 'rgba(96,165,250,0.08)', border: 'rgba(96,165,250,0.3)' },
};

function StatusChip({ status }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.DRAFT;
  return (
    <span style={{
      display: 'inline-block', padding: '2px 8px',
      fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px',
      letterSpacing: '0.2em', color: s.color, background: s.bg, border: `1px solid ${s.border}`,
    }}>
      {(status || '').replace('_', ' ')}
    </span>
  );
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

function formatRupees(amount) {
  if (amount == null || isNaN(Number(amount))) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

const inputStyle = {
  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
  fontFamily: "'Barlow', sans-serif", fontSize: '13px', padding: '9px 12px',
  outline: 'none', boxSizing: 'border-box',
};

function Label({ children }) {
  return (
    <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.16em', color: '#666', marginBottom: '6px' }}>
      {children}
    </label>
  );
}

function PrimaryButton({ children, disabled, onClick, fluid, style, size = 'md' }) {
  const padding = size === 'sm' ? '6px 12px' : '10px 18px';
  const fontSize = size === 'sm' ? '11px' : '13px';
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize, letterSpacing: '0.12em',
        color: '#000', background: disabled ? '#555' : '#f5c842', border: 'none',
        padding, cursor: disabled ? 'not-allowed' : 'pointer',
        flex: fluid ? 1 : 'initial', ...(style || {}),
      }}
    >
      {children}
    </button>
  );
}

function SecondaryButton({ children, disabled, onClick, fluid, size = 'md' }) {
  const padding = size === 'sm' ? '6px 12px' : '10px 18px';
  const fontSize = size === 'sm' ? '11px' : '13px';
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize, letterSpacing: '0.12em',
        color: '#fff', background: 'transparent', border: '1px solid #2a2a2a',
        padding, cursor: disabled ? 'not-allowed' : 'pointer',
        flex: fluid ? 1 : 'initial',
      }}
    >
      {children}
    </button>
  );
}

function DangerButton({ children, disabled, onClick, size = 'md' }) {
  const padding = size === 'sm' ? '6px 12px' : '10px 18px';
  const fontSize = size === 'sm' ? '11px' : '13px';
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      style={{
        fontFamily: "'Bebas Neue', sans-serif", fontSize, letterSpacing: '0.12em',
        color: '#ef4444', background: 'transparent', border: '1px solid rgba(239,68,68,0.4)',
        padding, cursor: disabled ? 'not-allowed' : 'pointer',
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

function Modal({ title, subtitle, children, onClose, maxWidth = '520px' }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px',
    }} onClick={onClose}>
      <div
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth, width: '100%', maxHeight: '85vh', overflow: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '18px 22px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.04em', color: '#fff' }}>
            {title}
          </div>
          {subtitle && (
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginTop: '2px' }}>
              {subtitle}
            </div>
          )}
        </div>
        <div style={{ padding: '18px 22px' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function Table({ children }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{
        width: '100%', borderCollapse: 'collapse',
        fontFamily: "'Barlow', sans-serif", fontSize: '13px',
      }}>
        {children}
      </table>
    </div>
  );
}

const tdStyle = { padding: '12px 14px', borderBottom: '1px solid #1a1a1a', verticalAlign: 'top' };
const thStyle = {
  textAlign: 'left', padding: '12px 14px', borderBottom: '1px solid #1a1a1a',
  fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
  letterSpacing: '0.18em', color: '#888', background: '#0d0d0d',
};

// ── Users tab ──
function UsersTab({ scope, showToast }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [filter, setFilter] = useState('');
  const [showSuspended, setShowSuspended] = useState('all');
  const [suspending, setSuspending] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/users');
      setUsers(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return users.filter((u) => {
      if (showSuspended === 'suspended' && !u.suspended) return false;
      if (showSuspended === 'active' && u.suspended) return false;
      if (!f) return true;
      return [u.email, u.display_name, u.id, u.university_name].some((v) => (v || '').toLowerCase().includes(f));
    });
  }, [users, filter, showSuspended]);

  const handleSuspend = async (user) => {
    const turningOn = !user.suspended;
    const reason = window.prompt(`${turningOn ? 'Suspend' : 'Restore'} ${user.display_name}? Optional reason:`);
    if (reason === null) return;
    let openAction = null;
    if (turningOn && scope === 'platform') {
      // Platform admin only: ask about open auctions if any (server still validates).
      const ans = window.prompt('If this user has OPEN/EXTENDED auctions, type "cancel" to cancel them or "allow_complete" to let them finish. Leave blank if none.', '');
      if (ans && !['cancel', 'allow_complete'].includes(ans.trim().toLowerCase())) {
        showToast('Invalid action — must be cancel or allow_complete.');
        return;
      }
      openAction = ans?.trim().toLowerCase() || null;
    }
    setSuspending(user.id);
    try {
      const body = { suspended: turningOn, reason };
      if (openAction) body.open_auction_action = openAction;
      await api.patch(`/admin/users/${user.id}/suspend`, body);
      showToast(turningOn ? 'User suspended.' : 'User restored.');
      load();
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to update user.');
    } finally {
      setSuspending(null);
    }
  };

  return (
    <div>
      {/* Filter bar */}
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap' }}>
        <input
          type="text" value={filter} onChange={(e) => setFilter(e.target.value)}
          placeholder="Search by name, email, or ID..."
          style={{ ...inputStyle, flex: 1, minWidth: '240px', maxWidth: '360px' }}
        />
        <select
          value={showSuspended} onChange={(e) => setShowSuspended(e.target.value)}
          style={{ ...inputStyle, width: 'auto', cursor: 'pointer' }}
        >
          <option value="all">All users</option>
          <option value="active">Active only</option>
          <option value="suspended">Suspended only</option>
        </select>
        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#555' }}>
          {filtered.length} of {users.length}
        </span>
      </div>

      <ErrorBox text={pageError} />
      {loading ? (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>
          Loading users...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyTable text="No users match the filter." />
      ) : (
        <Table>
          <thead>
            <tr>
              <th style={thStyle}>NAME</th>
              <th style={thStyle}>EMAIL</th>
              <th style={thStyle}>ROLE</th>
              <th style={thStyle}>UNIVERSITY</th>
              <th style={thStyle}>STATUS</th>
              <th style={thStyle}>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((u) => (
              <tr key={u.id}>
                <td style={tdStyle}>
                  <div style={{ color: '#fff' }}>{u.display_name}</div>
                  <div style={{ color: '#666', fontSize: '11px' }}>{u.id?.slice(0, 8)}</div>
                </td>
                <td style={{ ...tdStyle, color: '#bbb' }}>{u.email}</td>
                <td style={{ ...tdStyle, color: '#bbb', textTransform: 'capitalize' }}>
                  {(u.role || '').replace('_', ' ')}
                </td>
                <td style={{ ...tdStyle, color: '#bbb' }}>{u.university_name || '—'}</td>
                <td style={tdStyle}>
                  {u.suspended
                    ? <StatusChip status="SUSPENDED" />
                    : <span style={{ color: '#22c55e', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em' }}>ACTIVE</span>}
                  {u.verified === false && (
                    <div style={{ marginTop: '4px' }}>
                      <span style={{ color: '#ef4444', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px', letterSpacing: '0.18em' }}>UNVERIFIED</span>
                    </div>
                  )}
                </td>
                <td style={tdStyle}>
                  {u.suspended ? (
                    <PrimaryButton size="sm" disabled={suspending === u.id} onClick={() => handleSuspend(u)}>
                      RESTORE
                    </PrimaryButton>
                  ) : (
                    <DangerButton size="sm" disabled={suspending === u.id} onClick={() => handleSuspend(u)}>
                      SUSPEND
                    </DangerButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}

// ── Auctions tab ──
function AuctionsTab({ scope, showToast }) {
  const navigate = useNavigate();
  const [auctions, setAuctions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);
  const [forceCancelTarget, setForceCancelTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/auctions', {
        params: statusFilter ? { status: statusFilter } : {},
      });
      setAuctions(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load auctions.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return auctions;
    return auctions.filter((a) => [a.title, a.id, a.seller_name, a.code].some((v) => (v || '').toLowerCase().includes(s)));
  }, [auctions, search]);

  return (
    <div>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap' }}>
        <input
          type="text" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search title, code, seller..."
          style={{ ...inputStyle, flex: 1, minWidth: '240px', maxWidth: '360px' }}
        />
        <select
          value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
          style={{ ...inputStyle, width: 'auto', cursor: 'pointer' }}
        >
          <option value="">All statuses</option>
          {['DRAFT', 'PUBLISHED', 'OPEN', 'EXTENDED', 'AWARDED', 'FAILED', 'CANCELLED', 'ARCHIVED'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#555' }}>
          {filtered.length} of {auctions.length}
        </span>
      </div>

      <ErrorBox text={pageError} />
      {loading ? (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>
          Loading auctions...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyTable text="No auctions match the filter." />
      ) : (
        <Table>
          <thead>
            <tr>
              <th style={thStyle}>TITLE</th>
              <th style={thStyle}>SELLER</th>
              <th style={thStyle}>FORMAT</th>
              <th style={thStyle}>PRICE</th>
              <th style={thStyle}>STATUS</th>
              <th style={thStyle}>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((a) => (
              <tr key={a.id}>
                <td style={tdStyle}>
                  <button
                    type="button" onClick={() => navigate(`/auctions/${a.id}`)}
                    style={{ background: 'transparent', border: 'none', color: '#f5c842', cursor: 'pointer', padding: 0, fontFamily: "'Barlow', sans-serif", fontSize: '13px', textAlign: 'left' }}
                  >
                    {a.title}
                  </button>
                  <div style={{ color: '#666', fontSize: '11px' }}>
                    {a.code} · {(a.category || '').toUpperCase()}
                  </div>
                </td>
                <td style={{ ...tdStyle, color: '#bbb' }}>
                  {a.seller_name || a.seller_id?.slice(0, 8)}
                  <div style={{ color: '#666', fontSize: '11px' }}>{a.university_name || '—'}</div>
                </td>
                <td style={{ ...tdStyle, color: '#bbb', textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.1em' }}>
                  {(a.auction_type || '').replace('_', ' ')}
                </td>
                <td style={{ ...tdStyle, color: '#fff', fontFamily: "'Bebas Neue', sans-serif", fontSize: '15px' }}>
                  {formatRupees(a.current_price ?? a.starting_price)}
                </td>
                <td style={tdStyle}><StatusChip status={a.status} /></td>
                <td style={tdStyle}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <SecondaryButton size="sm" onClick={() => navigate(`/auctions/${a.id}`)}>VIEW</SecondaryButton>
                    {!['AWARDED', 'FAILED', 'CANCELLED', 'ARCHIVED'].includes(a.status) && (
                      <DangerButton size="sm" onClick={() => setRemoveTarget(a)}>REMOVE</DangerButton>
                    )}
                    {scope === 'platform' && ['OPEN', 'EXTENDED', 'PUBLISHED'].includes(a.status) && (
                      <DangerButton size="sm" onClick={() => setForceCancelTarget(a)}>FORCE CANCEL</DangerButton>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {removeTarget && (
        <ReasonModal
          title="REMOVE AUCTION"
          subtitle={`Remove "${removeTarget.title}" by moderation. The seller and bidders will be notified.`}
          confirmLabel="REMOVE"
          onClose={() => setRemoveTarget(null)}
          onConfirm={async (reason) => {
            try {
              await api.post(`/admin/auctions/${removeTarget.id}/remove`, { reason });
              showToast('Auction removed.');
              setRemoveTarget(null);
              load();
            } catch (err) {
              showToast(err.response?.data?.detail || 'Failed to remove.');
            }
          }}
        />
      )}
      {forceCancelTarget && (
        <ReasonModal
          title="FORCE CANCEL"
          subtitle={`Cancel "${forceCancelTarget.title}" immediately. All bids will be voided.`}
          confirmLabel="FORCE CANCEL"
          onClose={() => setForceCancelTarget(null)}
          onConfirm={async (reason) => {
            try {
              await api.post(`/admin/auctions/${forceCancelTarget.id}/force-cancel`, { reason });
              showToast('Auction force-cancelled.');
              setForceCancelTarget(null);
              load();
            } catch (err) {
              showToast(err.response?.data?.detail || 'Failed to cancel.');
            }
          }}
        />
      )}
    </div>
  );
}

function ReasonModal({ title, subtitle, confirmLabel, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    if (!reason.trim()) return;
    setSubmitting(true);
    await onConfirm(reason.trim());
    setSubmitting(false);
  };
  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} maxWidth="500px">
      <Label>Reason</Label>
      <textarea
        rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500}
        style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
        placeholder="Required — visible in audit log and to affected users."
      />
      <div style={{ display: 'flex', gap: '10px', marginTop: '14px' }}>
        <SecondaryButton onClick={onClose} disabled={submitting} fluid>CANCEL</SecondaryButton>
        <DangerButton onClick={submit} disabled={submitting || !reason.trim()}>
          {submitting ? 'WORKING...' : confirmLabel}
        </DangerButton>
      </div>
    </Modal>
  );
}

// ── Disputes tab ──
function DisputesTab({ showToast }) {
  const navigate = useNavigate();
  const [disputes, setDisputes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [statusFilter, setStatusFilter] = useState('OPEN');
  const [resolveTarget, setResolveTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/disputes');
      setDisputes(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load disputes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    if (!statusFilter) return disputes;
    return disputes.filter((d) => d.status === statusFilter);
  }, [disputes, statusFilter]);

  return (
    <div>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap' }}>
        <select
          value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
          style={{ ...inputStyle, width: 'auto', cursor: 'pointer' }}
        >
          <option value="">All statuses</option>
          <option value="OPEN">Open</option>
          <option value="RESOLVED">Resolved</option>
          <option value="DISMISSED">Dismissed</option>
          <option value="ACTION_TAKEN">Action taken</option>
        </select>
        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#555' }}>
          {filtered.length} of {disputes.length}
        </span>
      </div>

      <ErrorBox text={pageError} />
      {loading ? (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>
          Loading disputes...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyTable text="No disputes match the filter." />
      ) : (
        filtered.map((d) => (
          <div key={d.id} style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '14px 18px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <StatusChip status={d.status} />
                <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.16em', color: '#888' }}>
                  {(d.category || '').replace('_', ' ').toUpperCase()}
                </span>
              </div>
              <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#555' }}>
                {relativeTime(d.created_at)}
              </span>
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', marginBottom: '6px' }}>
              Reporter <code style={{ color: '#bbb' }}>{d.reporter_id?.slice(0, 8)}</code> ·
              Seller <code style={{ color: '#bbb' }}>{d.seller_id?.slice(0, 8)}</code> ·
              Winner <code style={{ color: '#bbb' }}>{(d.winner_id || '—').slice(0, 8)}</code>
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ddd', lineHeight: 1.5, marginBottom: '8px', whiteSpace: 'pre-wrap' }}>
              {d.details}
            </div>
            {d.resolution && (
              <div style={{ background: '#0a0a0a', border: '1px solid #1a1a1a', padding: '10px 12px', marginBottom: '8px' }}>
                <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#22c55e', marginBottom: '4px' }}>
                  RESOLUTION
                </div>
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ccc', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                  {d.resolution}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <SecondaryButton size="sm" onClick={() => navigate(`/auctions/${d.auction_id}`)}>VIEW AUCTION</SecondaryButton>
              {d.status === 'OPEN' && (
                <PrimaryButton size="sm" onClick={() => setResolveTarget(d)}>RESOLVE</PrimaryButton>
              )}
            </div>
          </div>
        ))
      )}

      {resolveTarget && (
        <ResolveDisputeModal
          dispute={resolveTarget}
          onClose={() => setResolveTarget(null)}
          onResolved={() => { setResolveTarget(null); showToast('Dispute resolved.'); load(); }}
        />
      )}
    </div>
  );
}

function ResolveDisputeModal({ dispute, onClose, onResolved }) {
  const [status, setStatus] = useState('RESOLVED');
  const [resolution, setResolution] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    if (!resolution.trim()) { setError('Please describe the resolution.'); return; }
    setError('');
    setSubmitting(true);
    try {
      await api.post(`/admin/disputes/${dispute.id}/resolve`, { status, resolution: resolution.trim() });
      onResolved();
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to resolve.');
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Modal title="RESOLVE DISPUTE" subtitle="Both parties and the platform admin team will be notified." onClose={onClose}>
      <ErrorBox text={error} />
      <Label>Outcome</Label>
      <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...inputStyle, cursor: 'pointer', marginBottom: '14px' }}>
        <option value="RESOLVED">Resolved</option>
        <option value="DISMISSED">Dismissed</option>
        <option value="ACTION_TAKEN">Action taken</option>
      </select>
      <Label>Resolution notes</Label>
      <textarea
        rows={4} value={resolution} onChange={(e) => setResolution(e.target.value)} maxLength={1000}
        style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
      />
      <div style={{ display: 'flex', gap: '10px', marginTop: '14px' }}>
        <SecondaryButton onClick={onClose} disabled={submitting} fluid>CANCEL</SecondaryButton>
        <PrimaryButton onClick={submit} disabled={submitting} fluid>
          {submitting ? 'SAVING...' : 'POST RESOLUTION'}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

// ── Affiliations tab ──
function AffiliationsTab({ showToast }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/users');
      setUsers(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const pending = useMemo(() => users.filter((u) => u.manual_affiliation_status === 'PENDING'), [users]);

  const handle = async (action, user) => {
    let reason = '';
    if (action === 'reject') {
      reason = window.prompt(`Reject ${user.display_name}'s affiliation request? Optional reason:`) || '';
      if (reason === null) return;
    }
    setBusy(user.id);
    try {
      if (action === 'approve') {
        await api.post(`/admin/affiliations/${user.id}/approve`);
        showToast('Affiliation approved.');
      } else {
        await api.post(`/admin/affiliations/${user.id}/reject`, { reason });
        showToast('Affiliation rejected.');
      }
      load();
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <ErrorBox text={pageError} />
      {loading ? (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>
          Loading affiliations...
        </div>
      ) : pending.length === 0 ? (
        <EmptyTable text="No pending affiliation requests." />
      ) : (
        <Table>
          <thead>
            <tr>
              <th style={thStyle}>NAME</th>
              <th style={thStyle}>EMAIL</th>
              <th style={thStyle}>REQUESTED UNIVERSITY</th>
              <th style={thStyle}>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {pending.map((u) => (
              <tr key={u.id}>
                <td style={tdStyle}>
                  <div style={{ color: '#fff' }}>{u.display_name}</div>
                  <div style={{ color: '#666', fontSize: '11px' }}>{u.id?.slice(0, 8)}</div>
                </td>
                <td style={{ ...tdStyle, color: '#bbb' }}>{u.email}</td>
                <td style={{ ...tdStyle, color: '#bbb' }}>
                  {u.university_name || '—'}
                  <div style={{ color: '#666', fontSize: '11px' }}>{u.manual_affiliation_tenant_id?.slice(0, 8)}</div>
                </td>
                <td style={tdStyle}>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <PrimaryButton size="sm" disabled={busy === u.id} onClick={() => handle('approve', u)}>APPROVE</PrimaryButton>
                    <DangerButton size="sm" disabled={busy === u.id} onClick={() => handle('reject', u)}>REJECT</DangerButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}

// ── Flagged reviews tab ──
function ReviewsTab({ showToast, scope }) {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/reviews/flagged');
      setReviews(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load reviews.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <ErrorBox text={pageError} />
      {loading ? (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>
          Loading reviews...
        </div>
      ) : reviews.length === 0 ? (
        <EmptyTable text="No flagged reviews to moderate." />
      ) : (
        reviews.map((r) => (
          <div key={r.id} style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '14px 18px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <span style={{
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '15px', color: '#f5c842', letterSpacing: '0.04em',
              }}>
                ★ {r.rating} / 5
              </span>
              <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#555' }}>
                {relativeTime(r.created_at)}
              </span>
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ddd', lineHeight: 1.5, marginBottom: '8px', whiteSpace: 'pre-wrap' }}>
              {r.comment || <em style={{ color: '#666' }}>No comment</em>}
            </div>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666' }}>
              {r.transaction_label} · review id {r.id?.slice(0, 8)}
            </div>
            {scope === 'platform' && (
              <div style={{ marginTop: '10px' }}>
                <DangerButton size="sm" onClick={() => setRemoveTarget(r)}>REMOVE REVIEW</DangerButton>
              </div>
            )}
          </div>
        ))
      )}

      {removeTarget && (
        <ReasonModal
          title="REMOVE REVIEW"
          subtitle="The reviewer will be notified and the review will be hidden from public profile views."
          confirmLabel="REMOVE"
          onClose={() => setRemoveTarget(null)}
          onConfirm={async (reason) => {
            try {
              await api.post(`/admin/reviews/${removeTarget.id}/remove`, { reason });
              showToast('Review removed.');
              setRemoveTarget(null);
              load();
            } catch (err) {
              showToast(err.response?.data?.detail || 'Failed.');
            }
          }}
        />
      )}
    </div>
  );
}

// ── Audit tab ──
function AuditTab() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [filters, setFilters] = useState({ entity_type: '', action: '', actor_id: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filters.entity_type) params.entity_type = filters.entity_type;
      if (filters.action) params.action = filters.action;
      if (filters.actor_id) params.actor_id = filters.actor_id;
      const { data } = await api.get('/admin/audit', { params });
      setRows(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load audit.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
        <select
          value={filters.entity_type}
          onChange={(e) => setFilters({ ...filters, entity_type: e.target.value })}
          style={{ ...inputStyle, width: 'auto', cursor: 'pointer' }}
        >
          <option value="">All entity types</option>
          {['auction', 'user', 'tenant', 'review', 'dispute'].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <input
          type="text" placeholder="Action filter (substring)..."
          value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })}
          style={{ ...inputStyle, width: '220px' }}
        />
        <input
          type="text" placeholder="Actor ID..."
          value={filters.actor_id} onChange={(e) => setFilters({ ...filters, actor_id: e.target.value })}
          style={{ ...inputStyle, width: '220px' }}
        />
      </div>

      <ErrorBox text={pageError} />
      {loading ? (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>
          Loading audit log...
        </div>
      ) : rows.length === 0 ? (
        <EmptyTable text="No audit entries match the filter." />
      ) : (
        <Table>
          <thead>
            <tr>
              <th style={thStyle}>WHEN</th>
              <th style={thStyle}>ACTION</th>
              <th style={thStyle}>ENTITY</th>
              <th style={thStyle}>ACTOR</th>
              <th style={thStyle}>METADATA</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id || `${r.timestamp}-${r.action}`}>
                <td style={{ ...tdStyle, color: '#bbb', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11px' }}>
                  {r.timestamp ? new Date(r.timestamp).toLocaleString() : '—'}
                </td>
                <td style={{ ...tdStyle, color: '#fff', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.1em' }}>
                  {r.action}
                </td>
                <td style={{ ...tdStyle, color: '#bbb' }}>
                  <code style={{ color: '#f5c842' }}>{r.entity_type}</code>
                  <div style={{ color: '#666', fontSize: '11px' }}>{(r.entity_id || '').slice(0, 12)}</div>
                </td>
                <td style={{ ...tdStyle, color: '#bbb', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11px' }}>
                  {(r.actor_id || '—').slice(0, 12)}
                </td>
                <td style={{ ...tdStyle, color: '#666', fontSize: '11px', maxWidth: '320px', wordBreak: 'break-word' }}>
                  {r.metadata ? <code style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{JSON.stringify(r.metadata)}</code> : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}

// ── Reports tab ──
function ReportsTab() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');

  useEffect(() => {
    api.get('/admin/reports')
      .then(({ data }) => { setReport(data); setPageError(''); })
      .catch((err) => setPageError(err.response?.data?.detail || 'Failed to load reports.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>Loading reports...</div>;
  }
  if (pageError) return <ErrorBox text={pageError} />;
  if (!report) return null;

  const FormatRow = ({ label, count, total }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #1a1a1a' }}>
      <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.16em', color: '#888' }}>
        {label.toUpperCase()}
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, marginLeft: '16px' }}>
        <div style={{ flex: 1, height: '6px', background: '#1a1a1a', position: 'relative' }}>
          <div style={{
            position: 'absolute', left: 0, top: 0, bottom: 0,
            width: total > 0 ? `${(count / total) * 100}%` : '0%',
            background: '#f5c842',
          }} />
        </div>
        <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '15px', color: '#fff', minWidth: '36px', textAlign: 'right' }}>
          {count}
        </span>
      </div>
    </div>
  );

  const totalAuctions = report.auctions_created || 0;

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '24px' }}>
        <ReportStat label="AUCTIONS CREATED" value={report.auctions_created} />
        <ReportStat label="BIDS PLACED" value={report.bids_placed} />
        <ReportStat label="ACTIVE USERS" value={report.active_users} />
        <ReportStat label="AVG AUCTION VALUE" value={formatRupees(report.average_auction_value)} />
      </div>

      <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '20px' }}>
        <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842', marginBottom: '14px' }}>
          FORMAT BREAKDOWN
        </div>
        {Object.entries(report.format_breakdown || {}).length === 0 ? (
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>No data yet.</div>
        ) : (
          Object.entries(report.format_breakdown).map(([fmt, count]) => (
            <FormatRow key={fmt} label={fmt} count={count} total={totalAuctions} />
          ))
        )}
      </div>
    </div>
  );
}

function ReportStat({ label, value }) {
  return (
    <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '16px 18px' }}>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em', color: '#555' }}>
        {label}
      </div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '28px', color: '#fff', marginTop: '4px', letterSpacing: '0.04em' }}>
        {value}
      </div>
    </div>
  );
}

// ── Tenants tab (platform only) ──
function TenantsTab({ showToast }) {
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/tenants');
      setTenants(Array.isArray(data) ? data : []);
      setPageError('');
    } catch (err) {
      setPageError(err.response?.data?.detail || 'Failed to load tenants.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#555' }}>
          {tenants.length} universit{tenants.length === 1 ? 'y' : 'ies'} on platform
        </span>
        <PrimaryButton onClick={() => setCreating(true)}>+ ADD UNIVERSITY</PrimaryButton>
      </div>

      <ErrorBox text={pageError} />
      {loading ? (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', padding: '20px 0' }}>
          Loading tenants...
        </div>
      ) : tenants.length === 0 ? (
        <EmptyTable text="No universities yet — add the first one to begin onboarding students." />
      ) : (
        <Table>
          <thead>
            <tr>
              <th style={thStyle}>NAME</th>
              <th style={thStyle}>EMAIL DOMAIN</th>
              <th style={thStyle}>CREATED</th>
            </tr>
          </thead>
          <tbody>
            {tenants.map((t) => (
              <tr key={t.id}>
                <td style={{ ...tdStyle, color: '#fff' }}>
                  {t.name}
                  <div style={{ color: '#666', fontSize: '11px' }}>{t.id?.slice(0, 12)}</div>
                </td>
                <td style={{ ...tdStyle, color: '#bbb', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px' }}>
                  @{t.domain}
                </td>
                <td style={{ ...tdStyle, color: '#666', fontSize: '12px' }}>
                  {relativeTime(t.created_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {creating && (
        <CreateTenantModal
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); showToast('University added.'); load(); }}
        />
      )}
    </div>
  );
}

function CreateTenantModal({ onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', domain: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    if (!form.name.trim() || !form.domain.trim()) {
      setError('Both name and email domain are required.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await api.post('/admin/tenants', { name: form.name.trim(), domain: form.domain.trim().toLowerCase() });
      onCreated();
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to create tenant.');
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Modal title="ADD UNIVERSITY" subtitle="Email domain controls auto-affiliation for students who sign up." onClose={onClose}>
      <ErrorBox text={error} />
      <div style={{ marginBottom: '14px' }}>
        <Label>University name</Label>
        <input
          type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="e.g. State University"
          style={inputStyle}
        />
      </div>
      <div style={{ marginBottom: '14px' }}>
        <Label>Email domain</Label>
        <input
          type="text" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })}
          placeholder="e.g. example.edu"
          style={inputStyle}
        />
      </div>
      <div style={{ display: 'flex', gap: '10px' }}>
        <SecondaryButton onClick={onClose} disabled={submitting} fluid>CANCEL</SecondaryButton>
        <PrimaryButton onClick={submit} disabled={submitting} fluid>
          {submitting ? 'CREATING...' : 'CREATE'}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

function EmptyTable({ text }) {
  return (
    <div style={{ padding: '40px 20px', textAlign: 'center', border: '1px dashed #1f1f1f' }}>
      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
        {text}
      </div>
    </div>
  );
}

// ── Main page ──
export default function AdminPage({ scope = 'university' }) {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState('users');
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(''), 3500);
  }, []);

  // Role gate.
  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate('/login'); return; }
    if (scope === 'platform' && user.role !== 'platform_admin') {
      navigate(user.role === 'university_admin' ? '/admin/university' : '/dashboard');
      return;
    }
    if (scope === 'university' && !['university_admin', 'platform_admin'].includes(user.role)) {
      navigate('/dashboard');
    }
  }, [user, authLoading, scope, navigate]);

  if (authLoading || !user) return null;

  const tabs = [
    { id: 'users', label: 'USERS' },
    { id: 'auctions', label: 'AUCTIONS' },
    { id: 'disputes', label: 'DISPUTES' },
    { id: 'affiliations', label: 'AFFILIATIONS' },
    { id: 'reviews', label: 'FLAGGED REVIEWS' },
    { id: 'audit', label: 'AUDIT LOG' },
    { id: 'reports', label: 'REPORTS' },
    ...(scope === 'platform' ? [{ id: 'tenants', label: 'UNIVERSITIES' }] : []),
  ];

  return (
    <Layout title={scope === 'platform' ? 'Platform Admin' : 'University Admin'}>
      <div style={{ padding: '32px 40px', maxWidth: '1280px' }}>
        {/* Header */}
        <div style={{ marginBottom: '24px' }}>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#f5c842' }}>
            {scope === 'platform' ? 'PLATFORM ADMIN' : 'UNIVERSITY ADMIN'}
          </div>
          <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '36px', letterSpacing: '0.04em', color: '#fff', margin: '4px 0 0' }}>
            {scope === 'platform' ? 'PLATFORM CONTROL' : 'UNIVERSITY CONTROL'}
          </h1>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666', marginTop: '4px' }}>
            {scope === 'platform'
              ? 'Cross‑university moderation, tenants, and platform configuration.'
              : `Moderation tools scoped to ${user.university_name || 'your university'}.`}
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '24px', borderBottom: '1px solid #1a1a1a', marginBottom: '20px', flexWrap: 'wrap' }}>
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
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab body */}
        {tab === 'users' && <UsersTab scope={scope} showToast={showToast} />}
        {tab === 'auctions' && <AuctionsTab scope={scope} showToast={showToast} />}
        {tab === 'disputes' && <DisputesTab showToast={showToast} />}
        {tab === 'affiliations' && <AffiliationsTab showToast={showToast} />}
        {tab === 'reviews' && <ReviewsTab scope={scope} showToast={showToast} />}
        {tab === 'audit' && <AuditTab />}
        {tab === 'reports' && <ReportsTab />}
        {tab === 'tenants' && scope === 'platform' && <TenantsTab showToast={showToast} />}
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
