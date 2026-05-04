import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import Button from '../components/Button';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';
import { isPdfUrl, PdfTile } from '../lib/attachments';
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from '@/components/ui/avatar';

// ── preset avatars (Naruto characters, proxied for cross-origin compatibility) ──
// Source: Narutopedia (Fandom). The Fandom CDN returns images with a strict
// Content-Security-Policy and an "inline; filename=*.webp" disposition that
// trips Firefox's Opaque Response Blocking when used cross-origin. We route
// through images.weserv.nl (a free, well-known image proxy) which strips the
// CSP and serves the bytes with a clean Content-Type, so browsers can render
// them as <img>. The proxy also resizes server-side so payloads stay small.
const _wsrv = (path) =>
  `https://wsrv.nl/?url=${encodeURIComponent(`static.wikia.nocookie.net${path}`)}&w=400&h=400&fit=cover&a=top&output=webp`;

const PRESET_AVATARS = [
  { name: 'Naruto Uzumaki', url: _wsrv('/naruto/images/d/d6/Naruto_Part_I.png/revision/latest') },
  { name: 'Sasuke Uchiha', url: _wsrv('/naruto/images/2/21/Sasuke_Part_1.png/revision/latest') },
  { name: 'Sakura Haruno', url: _wsrv('/naruto/images/6/64/Sakura_Part_1.png/revision/latest') },
  { name: 'Kakashi Hatake', url: _wsrv('/naruto/images/2/27/Kakashi_Hatake.png/revision/latest') },
  { name: 'Itachi Uchiha', url: _wsrv('/naruto/images/e/e9/Itachi_Child_OL.png/revision/latest') },
  { name: 'Hinata Hyūga', url: _wsrv('/naruto/images/9/97/Hinata.png/revision/latest') },
  { name: 'Shikamaru Nara', url: _wsrv('/naruto/images/4/44/Shikamaru_Part_I.png/revision/latest') },
  { name: 'Rock Lee', url: _wsrv('/naruto/images/9/97/Rock_Lee_Part_I.png/revision/latest') },
  { name: 'Neji Hyūga', url: _wsrv('/naruto/images/7/7e/Neji_Part_I.png/revision/latest') },
  { name: 'Gaara', url: _wsrv('/naruto/images/2/20/Gaara_in_Part_I.png/revision/latest') },
  { name: 'Jiraiya', url: _wsrv('/naruto/images/1/1f/Jiraiya_Young.png/revision/latest') },
  { name: 'Tsunade', url: _wsrv('/naruto/images/6/62/Kid_Tsunade.png/revision/latest') },
  { name: 'Madara Uchiha', url: _wsrv('/naruto/images/0/06/Kid_Madara.png/revision/latest') },
  { name: 'Minato Namikaze', url: _wsrv('/naruto/images/e/eb/Minato_Jonin.png/revision/latest') },
  { name: 'Obito Uchiha', url: _wsrv('/naruto/images/4/4a/Obito_Uchiha.png/revision/latest') },
  { name: 'Killer B', url: _wsrv('/naruto/images/6/63/Killer_B.png/revision/latest') },
];

const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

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
function formatRupees(amount, { decimals = 2 } = {}) {
  if (amount == null || isNaN(Number(amount))) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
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

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function initialsFromName(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ── small atoms ──
const inputStyle = {
  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
  fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '11px 14px',
  outline: 'none', boxSizing: 'border-box',
};

function Label({ children }) {
  return (
    <label style={{ display: 'block', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.16em', color: '#888', marginBottom: '8px' }}>
      {children}
    </label>
  );
}

function PrimaryButton({ children, disabled, onClick, fluid, style, type = 'button' }) {
  return (
    <Button type={type} disabled={disabled} onClick={onClick} style={{ flex: fluid ? 1 : 'initial', ...(style || {}) }}>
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

function StarRow({ rating, size = 14 }) {
  const value = Math.round(Number(rating) || 0);
  return (
    <span style={{ display: 'inline-flex', gap: '2px' }} aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          style={{
            display: 'inline-block', width: size, height: size,
            background: i <= value ? '#f5c842' : 'transparent',
            border: `1px solid ${i <= value ? '#f5c842' : '#2a2a2a'}`,
          }}
        />
      ))}
    </span>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '18px 22px', minWidth: '180px' }}>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.18em', color: '#777' }}>
        {label}
      </div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '30px', color: '#fff', marginTop: '6px', letterSpacing: '0.04em' }}>
        {value}
      </div>
      {hint && (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#777', marginTop: '4px' }}>
          {hint}
        </div>
      )}
    </div>
  );
}

// ── Avatar selection modal ──
function AvatarSelectModal({ initial, onClose, onSave, saving }) {
  const [selected, setSelected] = useState(initial || '');
  const [uploadError, setUploadError] = useState('');

  const handleFile = async (file) => {
    setUploadError('');
    if (!file) return;
    if (!file.type.startsWith('image/')) { setUploadError('Please choose an image file.'); return; }
    if (file.size > MAX_PHOTO_BYTES) { setUploadError(`Image must be under ${(MAX_PHOTO_BYTES / 1024 / 1024).toFixed(0)} MB.`); return; }
    try {
      const url = await fileToDataUrl(file);
      setSelected(url);
    } catch (e) {
      setUploadError('Failed to read the image file.');
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px',
    }} onClick={onClose}>
      <div
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth: '640px', width: '100%', maxHeight: '85vh', overflow: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.04em', color: '#fff' }}>
            CHOOSE YOUR AVATAR
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
            Pick a preset or upload your own (max 2 MB).
          </div>
        </div>

        <div style={{ padding: '20px 24px' }}>
          <ErrorBox text={uploadError} />

          {/* Preview row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '20px', padding: '12px 14px', background: '#0a0a0a', border: '1px solid #1a1a1a' }}>
            <Avatar className="h-16 w-16">
              {selected && <AvatarImage src={selected} alt="Selected avatar" />}
              <AvatarFallback>{initialsFromName(' ')}</AvatarFallback>
            </Avatar>
            <div style={{ flex: 1, fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888' }}>
              {selected ? 'Preview of your new avatar.' : 'No avatar selected — fallback shows your initials.'}
            </div>
            {selected && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setSelected('')} style={{ fontSize: '10px', padding: '6px 10px' }}>
                CLEAR
              </Button>
            )}
          </div>

          <Label>NARUTO CHARACTERS</Label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: '10px', marginBottom: '20px' }}>
            {PRESET_AVATARS.map(({ name, url }) => {
              const isSelected = selected === url;
              return (
                <button
                  key={url} type="button" onClick={() => setSelected(url)} title={name}
                  style={{
                    background: '#0a0a0a',
                    border: `2px solid ${isSelected ? '#f5c842' : '#1a1a1a'}`,
                    padding: '4px', cursor: 'pointer',
                    aspectRatio: '1 / 1', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <Avatar className="h-full w-full">
                    <AvatarImage
                      src={url}
                      alt={name}
                      style={{ objectFit: 'cover', objectPosition: 'top center' }}
                    />
                    <AvatarFallback>{name.charAt(0)}</AvatarFallback>
                  </Avatar>
                </button>
              );
            })}
          </div>

          <Label>UPLOAD CUSTOM</Label>
          <label
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '20px', border: '1px dashed #2a2a2a',
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px',
              letterSpacing: '0.16em', color: '#888', cursor: 'pointer',
            }}
          >
            <input
              type="file" accept="image/*"
              onChange={(e) => handleFile(e.target.files?.[0])}
              style={{ display: 'none' }}
            />
            CHOOSE IMAGE
          </label>

          <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
            <SecondaryButton onClick={onClose} disabled={saving} fluid>CANCEL</SecondaryButton>
            <PrimaryButton onClick={() => onSave(selected)} disabled={saving} fluid>
              {saving ? 'SAVING...' : 'SAVE AVATAR'}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Edit profile modal (display name only) ──
function EditProfileModal({ initialName, onClose, onSaved }) {
  const [name, setName] = useState(initialName || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!name.trim() || name.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const { data } = await api.put('/users/me', { display_name: name.trim() });
      onSaved(data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to save.');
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
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth: '440px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.04em', color: '#fff' }}>
            EDIT PROFILE
          </div>
        </div>
        <div style={{ padding: '20px 24px' }}>
          <ErrorBox text={error} />
          <Label>Display name</Label>
          <input
            type="text" value={name} onChange={(e) => setName(e.target.value)}
            style={inputStyle} maxLength={80}
            onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
          />
          <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
            <SecondaryButton onClick={onClose} disabled={saving} fluid>CANCEL</SecondaryButton>
            <PrimaryButton onClick={submit} disabled={saving} fluid>
              {saving ? 'SAVING...' : 'SAVE'}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Affiliation request modal ──
function AffiliationModal({ onClose, onSubmitted }) {
  const [tenants, setTenants] = useState([]);
  const [tenantId, setTenantId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/tenants').then(({ data }) => {
      setTenants(Array.isArray(data) ? data : []);
    }).catch(() => setTenants([]));
  }, []);

  const submit = async () => {
    if (!tenantId) { setError('Please select a university.'); return; }
    setError('');
    setSubmitting(true);
    try {
      await api.post('/users/affiliation/request', { tenant_id: tenantId });
      onSubmitted();
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to submit request.');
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
        style={{ background: '#0d0d0d', border: '1px solid #2a2a2a', maxWidth: '480px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #1a1a1a' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.04em', color: '#fff' }}>
            REQUEST UNIVERSITY AFFILIATION
          </div>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
            An admin will review and approve your manual affiliation.
          </div>
        </div>
        <div style={{ padding: '20px 24px' }}>
          <ErrorBox text={error} />
          <Label>University</Label>
          <select
            value={tenantId} onChange={(e) => setTenantId(e.target.value)}
            style={{ ...inputStyle, cursor: 'pointer' }}
          >
            <option value="" style={{ background: '#111' }}>Select a university...</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id} style={{ background: '#111' }}>{t.name}</option>
            ))}
          </select>
          <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
            <SecondaryButton onClick={onClose} disabled={submitting} fluid>CANCEL</SecondaryButton>
            <PrimaryButton onClick={submit} disabled={submitting} fluid>
              {submitting ? 'SENDING...' : 'SEND REQUEST'}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Listing tile (for active_listings tab) ──
function ListingTile({ auction, onView }) {
  const cover = (auction.photos && auction.photos[0]) || null;
  const cfg = STATUS_STYLE[auction.status] || STATUS_STYLE.DRAFT;
  return (
    <button
      type="button" onClick={() => onView(auction)}
      style={{
        textAlign: 'left', background: '#0d0d0d', border: '1px solid #1a1a1a',
        padding: 0, cursor: 'pointer', overflow: 'hidden', display: 'block', width: '100%',
      }}
    >
      <div style={{ aspectRatio: '4 / 3', background: '#0a0a0a', borderBottom: '1px solid #1a1a1a' }}>
        {cover ? (
          isPdfUrl(cover) ? (
            <PdfTile small />
          ) : (
            <img src={cover} alt={auction.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          )
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Bebas Neue', sans-serif", color: '#222', fontSize: '14px' }}>
            {(auction.title || '').slice(0, 30)}
          </div>
        )}
      </div>
      <div style={{ padding: '12px 14px' }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '15px', color: '#fff', letterSpacing: '0.03em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {auction.title}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '17px', color: '#f5c842' }}>
            {formatRupees(auction.current_price ?? auction.starting_price, { decimals: 0 })}
          </span>
          <span style={{
            fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px', letterSpacing: '0.16em',
            color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.border}`, padding: '2px 8px',
          }}>
            {auction.status}
          </span>
        </div>
      </div>
    </button>
  );
}

// ── Review row ──
function ReviewRow({ review }) {
  return (
    <div style={{ background: '#0d0d0d', border: '1px solid #1a1a1a', padding: '16px 18px', marginBottom: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <StarRow rating={review.rating} />
          <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.18em', color: '#888' }}>
            {review.transaction_label || 'Transaction'}
          </span>
        </div>
        <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666' }}>
          {relativeTime(review.created_at)}
        </span>
      </div>
      {review.comment && (
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#ddd', lineHeight: 1.5 }}>
          {review.comment}
        </div>
      )}
    </div>
  );
}

// ── History row (for closed transactions) ──
function historyVerb(role, status) {
  if (role === 'winner') return 'Won';
  if (status === 'AWARDED' || status === 'ARCHIVED') return 'Sold';
  if (status === 'FAILED') return 'Failed';
  if (status === 'CANCELLED') return 'Cancelled';
  return 'Listed';
}

function HistoryRow({ entry }) {
  const cfg = STATUS_STYLE[entry.status] || STATUS_STYLE.ARCHIVED;
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#0d0d0d', border: '1px solid #1a1a1a', marginBottom: '8px' }}>
      <div>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#fff' }}>
          {entry.title || 'Auction'}
        </div>
        <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#666' }}>
          {historyVerb(entry.role, entry.status)} · {relativeTime(entry.closed_at)}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {entry.winning_amount != null && (
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '16px', color: '#fff' }}>
            {formatRupees(entry.winning_amount)}
          </span>
        )}
        <span style={{
          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em',
          color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.border}`, padding: '2px 8px',
        }}>
          {entry.status}
        </span>
      </div>
    </div>
  );
}

// ── Main page ──
export default function ProfilePage() {
  const { user_id } = useParams();
  const navigate = useNavigate();
  const { user: authUser, refresh } = useAuth();

  const isOwn = !user_id || (authUser && user_id === authUser.id);

  const [profile, setProfile] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [reviewsCursor, setReviewsCursor] = useState(null);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  const [activeListings, setActiveListings] = useState([]);
  const [listingsCursor, setListingsCursor] = useState(null);
  const [listingsHasMore, setListingsHasMore] = useState(false);
  const [history, setHistory] = useState([]);
  const [trustNote, setTrustNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [tab, setTab] = useState('reviews');
  const [toast, setToast] = useState('');

  const [editingName, setEditingName] = useState(false);
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [requestingAffiliation, setRequestingAffiliation] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(''), 3500);
  }, []);

  const targetUserId = isOwn ? authUser?.id : user_id;

  // Load profile data.
  const load = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      if (isOwn) {
        // Own profile: rich data via /auth/me + /users/me/history.
        const [meRes, histRes, publicRes] = await Promise.all([
          api.get('/auth/me'),
          api.get('/users/me/history'),
          // Public view also gives us paginated reviews + trust note.
          authUser ? api.get(`/users/${authUser.id}/public`).catch(() => ({ data: null })) : Promise.resolve({ data: null }),
        ]);
        setProfile(meRes.data);
        const hist = histRes.data || {};
        setActiveListings(Array.isArray(hist.selling) ? hist.selling.filter((a) => ['PUBLISHED', 'OPEN', 'EXTENDED'].includes(a.status)) : []);
        setListingsHasMore(false);
        setListingsCursor(null);
        setHistory(buildOwnHistory(hist));
        const pub = publicRes.data;
        if (pub) {
          setReviews(pub.reviews || []);
          setReviewsCursor(pub.reviews_next_cursor || null);
          setReviewsHasMore(!!pub.reviews_next_cursor);
          setTrustNote(pub.trust_note || '');
        } else {
          setReviews(hist.reviews_received || []);
          setReviewsHasMore(false);
          setReviewsCursor(null);
          setTrustNote('');
        }
      } else {
        const { data } = await api.get(`/users/${user_id}/public`);
        setProfile(data.user);
        setReviews(data.reviews || []);
        setReviewsCursor(data.reviews_next_cursor || null);
        setReviewsHasMore(!!data.reviews_next_cursor);
        setActiveListings(data.active_listings || []);
        setListingsCursor(data.active_listings_next_cursor || null);
        setListingsHasMore(!!data.active_listings_next_cursor);
        setHistory(buildPublicHistory(data));
        setTrustNote(data.trust_note || '');
      }
    } catch (err) {
      const status = err.response?.status;
      if (status === 404) setPageError('User not found.');
      else setPageError(err.response?.data?.detail || 'Failed to load profile.');
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [isOwn, user_id, authUser]);

  useEffect(() => { load(); }, [load]);

  const loadMoreReviews = async () => {
    if (!reviewsCursor || !targetUserId) return;
    try {
      const { data } = await api.get(`/users/${targetUserId}/public`, { params: { review_cursor: reviewsCursor } });
      setReviews((prev) => [...prev, ...(data.reviews || [])]);
      setReviewsCursor(data.reviews_next_cursor || null);
      setReviewsHasMore(!!data.reviews_next_cursor);
    } catch {
      // ignore
    }
  };

  const loadMoreListings = async () => {
    if (!listingsCursor || !targetUserId) return;
    try {
      const { data } = await api.get(`/users/${targetUserId}/public`, { params: { listing_cursor: listingsCursor } });
      setActiveListings((prev) => [...prev, ...(data.active_listings || [])]);
      setListingsCursor(data.active_listings_next_cursor || null);
      setListingsHasMore(!!data.active_listings_next_cursor);
    } catch {
      // ignore
    }
  };

  const handleAvatarSave = async (newPic) => {
    setSavingAvatar(true);
    try {
      await api.put('/users/me', { profile_picture: newPic || '' });
      setPickingAvatar(false);
      await refresh?.();
      await load();
      showToast('Avatar updated.');
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to update avatar.');
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleNameSaved = async (updated) => {
    setEditingName(false);
    setProfile((prev) => ({ ...prev, ...updated }));
    await refresh?.();
    showToast('Display name updated.');
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.delete('/users/me');
      showToast('Account marked for deletion.');
      setConfirmDelete(false);
      await refresh?.();
      navigate('/');
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to delete account.');
    } finally {
      setDeleting(false);
    }
  };

  // ── render ──
  if (loading) {
    return (
      <Layout title="Profile">
        <div style={{ padding: '60px 40px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
          Loading profile...
        </div>
      </Layout>
    );
  }

  if (pageError || !profile) {
    return (
      <Layout title="Profile">
        <div style={{ padding: '60px 40px', textAlign: 'center' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px', color: '#1f1f1f', marginBottom: '10px' }}>
            {pageError || 'Profile unavailable.'}
          </div>
          <Button onClick={() => navigate('/auctions')} style={{ marginTop: '16px', fontSize: '14px', padding: '12px 24px' }}>
            BACK TO LIVE AUCTIONS
          </Button>
        </div>
      </Layout>
    );
  }

  const initials = initialsFromName(profile.display_name);
  const isVerified = !!profile.verified;
  const showAffiliation = !profile.tenant_id && profile.manual_affiliation_status !== 'PENDING';
  const affiliationPending = profile.manual_affiliation_status === 'PENDING';
  const isSuspended = profile.suspended || profile.account_status === 'SUSPENDED';

  return (
    <Layout title={profile.display_name || 'Profile'}>
      <div style={{ padding: '32px 40px', maxWidth: '1100px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px', marginBottom: '28px', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Avatar className="h-24 w-24">
              {profile.profile_picture && (
                <AvatarImage src={profile.profile_picture} alt={profile.display_name} />
              )}
              <AvatarFallback>{initials}</AvatarFallback>
              {isVerified && (
                <AvatarBadge className="bg-green-500 dark:bg-green-700 h-3.5 w-3.5" />
              )}
            </Avatar>
            {isOwn && (
              <Button
                type="button" size="sm" onClick={() => setPickingAvatar(true)}
                style={{
                  position: 'absolute', bottom: '-6px', left: '50%', transform: 'translateX(-50%)',
                  fontSize: '9px', padding: '4px 10px',
                }}
              >
                CHANGE
              </Button>
            )}
          </div>

          <div style={{ flex: 1, minWidth: '260px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '44px', letterSpacing: '0.04em', color: '#fff', margin: 0, lineHeight: 1.05 }}>
                {profile.display_name}
              </h1>
              {isVerified && (
                <span style={{
                  fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.18em',
                  color: '#22c55e', background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.3)', padding: '4px 12px',
                }}>
                  VERIFIED
                </span>
              )}
              {isSuspended && (
                <span style={{
                  fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.18em',
                  color: '#ef4444', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', padding: '4px 12px',
                }}>
                  SUSPENDED
                </span>
              )}
              {isOwn && (
                <Button type="button" variant="secondary" size="sm" onClick={() => setEditingName(true)} style={{ fontSize: '12px', padding: '6px 12px' }}>
                  EDIT NAME
                </Button>
              )}
            </div>
            <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {profile.role && (
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#bbb' }}>
                  {profile.role.replace('_', ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                </div>
              )}
              {profile.university_name && (
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#888' }}>
                  {profile.university_name}
                </div>
              )}
              {isOwn && profile.email && (
                <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#666' }}>
                  {profile.email}
                </div>
              )}
            </div>
            {trustNote && (
              <div style={{ marginTop: '10px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#666' }}>
                {trustNote}
              </div>
            )}
            {affiliationPending && (
              <div style={{ marginTop: '10px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#f5c842' }}>
                Affiliation request pending review.
              </div>
            )}
          </div>
        </div>

        {/* Stats */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginBottom: '28px' }}>
          <Stat
            label="RATING"
            value={profile.rating_count ? Number(profile.rating_avg || 0).toFixed(1) : '—'}
            hint={profile.rating_count ? `${profile.rating_count} review${profile.rating_count === 1 ? '' : 's'}` : 'No ratings yet'}
          />
          <Stat label="COMPLETED AUCTIONS" value={profile.completed_auctions || 0} />
          <Stat label="ACTIVE LISTINGS" value={activeListings.length} />
        </div>

        {/* Own-only actions */}
        {isOwn && (
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '24px' }}>
            {showAffiliation && (
              <SecondaryButton onClick={() => setRequestingAffiliation(true)}>
                REQUEST UNIVERSITY AFFILIATION
              </SecondaryButton>
            )}
            <DangerButton onClick={() => setConfirmDelete(true)}>DELETE ACCOUNT</DangerButton>
          </div>
        )}

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '24px', borderBottom: '1px solid #1a1a1a', marginBottom: '20px' }}>
          {[
            { id: 'reviews', label: `REVIEWS${reviews.length ? ` (${reviews.length})` : ''}` },
            { id: 'listings', label: `LISTINGS${activeListings.length ? ` (${activeListings.length})` : ''}` },
            { id: 'history', label: `HISTORY${history.length ? ` (${history.length})` : ''}` },
          ].map((t) => (
            <Button
              key={t.id}
              variant="ghost"
              size="sm"
              onClick={() => setTab(t.id)}
              style={{
                fontSize: '12px', borderRadius: 0, padding: '12px 0',
                color: tab === t.id ? '#f5c842' : '#666',
                borderBottom: tab === t.id ? '2px solid #f5c842' : '2px solid transparent',
                marginBottom: '-1px',
              }}
            >
              {t.label}
            </Button>
          ))}
        </div>

        {/* Tab body */}
        {tab === 'reviews' && (
          <div>
            {reviews.length === 0 ? (
              <EmptyState text="No reviews yet." />
            ) : (
              <>
                {reviews.map((r) => <ReviewRow key={r.id} review={r} />)}
                {reviewsHasMore && (
                  <div style={{ textAlign: 'center', marginTop: '16px' }}>
                    <SecondaryButton onClick={loadMoreReviews}>LOAD MORE REVIEWS</SecondaryButton>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'listings' && (
          <div>
            {activeListings.length === 0 ? (
              <EmptyState text="No active listings." />
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '14px' }}>
                  {activeListings.map((a) => (
                    <ListingTile key={a.id} auction={a} onView={(x) => navigate(`/auctions/${x.id}`)} />
                  ))}
                </div>
                {listingsHasMore && (
                  <div style={{ textAlign: 'center', marginTop: '16px' }}>
                    <SecondaryButton onClick={loadMoreListings}>LOAD MORE LISTINGS</SecondaryButton>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div>
            {history.length === 0 ? (
              <EmptyState text="No completed transactions yet." />
            ) : (
              history.map((h, i) => <HistoryRow key={`${h.id}-${i}`} entry={h} />)
            )}
          </div>
        )}
      </div>

      {pickingAvatar && (
        <AvatarSelectModal
          initial={profile.profile_picture}
          onClose={() => setPickingAvatar(false)}
          onSave={handleAvatarSave}
          saving={savingAvatar}
        />
      )}
      {editingName && (
        <EditProfileModal
          initialName={profile.display_name}
          onClose={() => setEditingName(false)}
          onSaved={handleNameSaved}
        />
      )}
      {requestingAffiliation && (
        <AffiliationModal
          onClose={() => setRequestingAffiliation(false)}
          onSubmitted={() => {
            setRequestingAffiliation(false);
            showToast('Affiliation request sent for review.');
            load();
          }}
        />
      )}
      {confirmDelete && (
        <ConfirmDeleteModal
          onClose={() => setConfirmDelete(false)}
          onConfirm={handleDelete}
          deleting={deleting}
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

function EmptyState({ text }) {
  return (
    <div style={{ padding: '40px 20px', textAlign: 'center', border: '1px dashed #1f1f1f' }}>
      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#888' }}>
        {text}
      </div>
    </div>
  );
}

function ConfirmDeleteModal({ onClose, onConfirm, deleting }) {
  const [acknowledged, setAcknowledged] = useState(false);
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px',
    }} onClick={onClose}>
      <div
        style={{ background: '#0d0d0d', border: '1px solid rgba(239,68,68,0.4)', maxWidth: '480px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid rgba(239,68,68,0.2)' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '22px', letterSpacing: '0.04em', color: '#ef4444' }}>
            DELETE ACCOUNT
          </div>
        </div>
        <div style={{ padding: '20px 24px' }}>
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#bbb', lineHeight: 1.6, marginBottom: '14px' }}>
            Your account will be marked <strong>PENDING_DELETION</strong> with a 30-day grace period.
            You will not be able to bid, list, or sign in during this period.
            Active auctions must be closed or cancelled before deletion.
          </div>
          <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: 'pointer', marginBottom: '20px' }}>
            <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} style={{ marginTop: '4px' }} />
            <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#aaa', lineHeight: 1.5 }}>
              I understand this action cannot be reversed once the grace period elapses.
            </span>
          </label>
          <div style={{ display: 'flex', gap: '10px' }}>
            <SecondaryButton onClick={onClose} disabled={deleting} fluid>CANCEL</SecondaryButton>
            <DangerButton onClick={onConfirm} disabled={!acknowledged || deleting}>
              {deleting ? 'DELETING...' : 'DELETE ACCOUNT'}
            </DangerButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── helpers for own-history ──
function buildOwnHistory(hist) {
  const won = (hist.won || []).map((a) => ({ ...a, role: 'winner' }));
  const sold = (hist.selling || []).filter((a) => ['AWARDED', 'FAILED', 'CANCELLED', 'ARCHIVED'].includes(a.status))
    .map((a) => ({ ...a, role: 'seller' }));
  return [...sold, ...won].sort((a, b) => {
    const ta = a.closed_at ? new Date(a.closed_at).getTime() : 0;
    const tb = b.closed_at ? new Date(b.closed_at).getTime() : 0;
    return tb - ta;
  });
}

function buildPublicHistory(data) {
  const sold = (data.seller_history || []).map((a) => ({ ...a, role: 'seller' }));
  const won = (data.buyer_history || []).map((a) => ({ ...a, role: 'winner' }));
  return [...sold, ...won].sort((a, b) => {
    const ta = a.closed_at ? new Date(a.closed_at).getTime() : 0;
    const tb = b.closed_at ? new Date(b.closed_at).getTime() : 0;
    return tb - ta;
  });
}
