import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { FileUploaderRegular } from '@uploadcare/react-uploader';
import '@uploadcare/react-uploader/core.css';
import Layout from '../components/Layout';
import Button from '../components/Button';
import api from '../lib/api';
import { isPdfUrl, uploadcareThumb } from '../lib/attachments';

const UPLOADCARE_PUBLIC_KEY = process.env.REACT_APP_UPLOADCARE_PUBLIC_KEY || '';

const CATEGORIES = ['textbooks', 'electronics', 'services', 'clothing', 'furniture', 'sports', 'collectibles', 'other'];
const CATEGORY_LABELS = {
  textbooks: 'Textbooks', electronics: 'Electronics', services: 'Services',
  clothing: 'Clothing', furniture: 'Furniture', sports: 'Sports',
  collectibles: 'Collectibles', other: 'Other',
};
const CONDITIONS = ['new', 'like_new', 'good', 'fair', 'poor'];
const CONDITION_LABELS = { new: 'New', like_new: 'Like New', good: 'Good', fair: 'Fair', poor: 'Poor' };

const MIN_PHOTOS = 2;
const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ACCEPTED_MIMES = ['image/', 'application/pdf'];

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('read_failed'));
    reader.readAsDataURL(file);
  });
}

const AUCTION_TYPES = [
  {
    key: 'forward',
    icon: '↑',
    label: 'FORWARD',
    sub: 'Classic auction',
    desc: 'Price starts low, bidders compete upward. Highest bid wins at close.',
  },
  {
    key: 'reverse',
    icon: '↓',
    label: 'REVERSE',
    sub: 'Lowest bid wins',
    desc: 'Seller posts a need, bidders compete downward. Lowest offer wins.',
  },
  {
    key: 'sealed_bid',
    icon: '✉',
    label: 'SEALED BID',
    sub: 'Secret bids',
    desc: 'All bids hidden until auction closes. One shot — highest bid wins.',
  },
  {
    key: 'dutch',
    icon: '⏷',
    label: 'DUTCH',
    sub: 'Price drops over time',
    desc: 'Price starts high and drops on a timer. First to accept wins.',
  },
];

const inputStyle = {
  width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', color: '#fff',
  fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '11px 14px',
  outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
};
const labelStyle = {
  fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px',
  letterSpacing: '0.15em', color: '#666', textTransform: 'uppercase',
  display: 'block', marginBottom: '7px',
};

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: '18px' }}>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  );
}

// ── Step 1: Item Details ──
function StepDetails({ form, onChange }) {
  return (
    <div>
      <Field label="Item Title *">
        <input
          type="text" value={form.title} onChange={e => onChange('title', e.target.value)}
          placeholder="e.g. MacBook Pro 2021" style={inputStyle}
          onFocus={e => e.target.style.borderColor = '#f5c842'}
          onBlur={e => e.target.style.borderColor = '#2a2a2a'}
        />
      </Field>
      <Field label="Description">
        <textarea
          value={form.description} onChange={e => onChange('description', e.target.value)}
          placeholder="Describe your item, include any relevant details..."
          rows={4}
          style={{ ...inputStyle, resize: 'vertical', lineHeight: '1.5' }}
          onFocus={e => e.target.style.borderColor = '#f5c842'}
          onBlur={e => e.target.style.borderColor = '#2a2a2a'}
        />
      </Field>
      <div style={{ display: 'flex', gap: '16px' }}>
        <div style={{ flex: 1 }}>
          <Field label="Category">
            <select
              value={form.category} onChange={e => onChange('category', e.target.value)}
              style={{ ...inputStyle, cursor: 'pointer', color: form.category ? '#fff' : '#555' }}
              onFocus={e => e.target.style.borderColor = '#f5c842'}
              onBlur={e => e.target.style.borderColor = '#2a2a2a'}
            >
              {CATEGORIES.map(c => (
                <option key={c} value={c} style={{ background: '#111' }}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div style={{ flex: 1 }}>
          <Field label="Condition">
            <select
              value={form.condition} onChange={e => onChange('condition', e.target.value)}
              style={{ ...inputStyle, cursor: 'pointer' }}
              onFocus={e => e.target.style.borderColor = '#f5c842'}
              onBlur={e => e.target.style.borderColor = '#2a2a2a'}
            >
              {CONDITIONS.map(c => (
                <option key={c} value={c} style={{ background: '#111' }}>{CONDITION_LABELS[c]}</option>
              ))}
            </select>
          </Field>
        </div>
      </div>
      <Field label="Visibility">
        <div style={{ display: 'flex', gap: '8px' }}>
          {['public', 'university', 'private'].map(v => (
            <button
              key={v}
              type="button"
              onClick={() => onChange('visibility', v)}
              style={{
                flex: 1, fontFamily: "'Bebas Neue', sans-serif", fontSize: '13px', letterSpacing: '0.08em',
                color: form.visibility === v ? '#000' : '#555',
                background: form.visibility === v ? '#f5c842' : 'transparent',
                border: `1px solid ${form.visibility === v ? '#f5c842' : '#2a2a2a'}`,
                padding: '10px', cursor: 'pointer', transition: 'all 0.15s',
              }}
            >
              {v === 'university' ? 'UNIVERSITY' : v.toUpperCase()}
            </button>
          ))}
        </div>
        <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#444', marginTop: '6px' }}>
          {form.visibility === 'public' && 'Visible to everyone on CampusBid.'}
          {form.visibility === 'university' && 'Only students from your university can see and bid.'}
          {form.visibility === 'private' && 'Invite-only. You share a join code with specific bidders.'}
        </p>
      </Field>
    </div>
  );
}

// ── Step 2: Choose Engine ──
function StepEngine({ form, onChange }) {
  return (
    <div>
      <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#555', marginBottom: '24px' }}>
        Choose how your auction works. Each format has different rules for bidding and winning.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        {AUCTION_TYPES.map(t => {
          const selected = form.auction_type === t.key;
          return (
            <div
              key={t.key}
              onClick={() => onChange('auction_type', t.key)}
              style={{
                background: selected ? 'rgba(245,200,66,0.06)' : '#0d0d0d',
                border: `1px solid ${selected ? '#f5c842' : '#1f1f1f'}`,
                padding: '20px', cursor: 'pointer', transition: 'all 0.15s',
                position: 'relative',
              }}
              onMouseEnter={e => { if (!selected) e.currentTarget.style.borderColor = '#333'; }}
              onMouseLeave={e => { if (!selected) e.currentTarget.style.borderColor = '#1f1f1f'; }}
            >
              {selected && (
                <div style={{ position: 'absolute', top: '12px', right: '12px', width: '8px', height: '8px', borderRadius: '50%', background: '#f5c842' }} />
              )}
              <div style={{
                fontFamily: "'Bebas Neue', sans-serif",
                fontSize: '20px', letterSpacing: '0.1em',
                color: selected ? '#f5c842' : '#333',
                border: `1px solid ${selected ? '#f5c842' : '#222'}`,
                display: 'inline-block', padding: '4px 10px', marginBottom: '10px',
              }}>{t.code}</div>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.06em', color: selected ? '#f5c842' : '#fff', marginBottom: '2px' }}>{t.label}</div>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.1em', color: '#555', marginBottom: '10px' }}>{t.sub}</div>
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#444', lineHeight: '1.5' }}>{t.desc}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Photo Uploader (used on Pricing step) ──
function PhotoUploader({ photos, onChange }) {
  const inputRef = useRef(null);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const addFiles = async (fileList) => {
    setError('');
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) { setError(`Maximum ${MAX_PHOTOS} attachments.`); return; }
    const accepted = [];
    let localError = '';
    for (const f of files.slice(0, remaining)) {
      const okMime = ACCEPTED_MIMES.some((prefix) => f.type.startsWith(prefix));
      if (!okMime) { localError = 'Only images or PDFs are allowed.'; continue; }
      if (f.size > MAX_PHOTO_BYTES) { localError = `Each file must be 5MB or less. Use the cloud uploader for larger PDFs.`; continue; }
      try {
        accepted.push(await fileToDataUrl(f));
      } catch {
        localError = 'Could not read file. Try another.';
      }
    }
    if (accepted.length) onChange([...photos, ...accepted]);
    if (files.length > remaining && !localError) {
      localError = `Only ${remaining} more file${remaining === 1 ? '' : 's'} could be added (max ${MAX_PHOTOS}).`;
    }
    if (localError) setError(localError);
  };

  const addUploadcareUrls = (urls) => {
    setError('');
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) { setError(`Maximum ${MAX_PHOTOS} attachments.`); return; }
    const next = urls.slice(0, remaining);
    if (next.length) onChange([...photos, ...next]);
    if (urls.length > remaining) {
      setError(`Only ${remaining} more file${remaining === 1 ? '' : 's'} could be added (max ${MAX_PHOTOS}).`);
    }
  };

  const remove = (idx) => onChange(photos.filter((_, i) => i !== idx));
  const makeCover = (idx) => {
    if (idx === 0) return;
    const next = [...photos];
    const [item] = next.splice(idx, 1);
    next.unshift(item);
    onChange(next);
  };

  const slots = Array.from({ length: MAX_PHOTOS }, (_, i) => photos[i] || null);
  const count = photos.length;
  const meetsMin = count >= MIN_PHOTOS;
  const counterColor = count === 0 ? '#666' : meetsMin ? '#f5c842' : '#ef4444';

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
        <label style={labelStyle}>Photos / PDFs *</label>
        <span style={{
          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px',
          letterSpacing: '0.14em', color: counterColor,
        }}>
          {count}/{MAX_PHOTOS}
        </span>
      </div>
      <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#444', marginBottom: '12px' }}>
        Min {MIN_PHOTOS} · Max {MAX_PHOTOS} · JPG / PNG / WEBP / PDF · 5MB inline (use cloud upload for larger files)
      </div>

      {error && (
        <div style={{
          background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)',
          padding: '8px 12px', marginBottom: '12px',
          fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#ef4444',
        }}>
          {error}
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); if (!dragOver) setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
        style={{
          border: `1px dashed ${dragOver ? '#f5c842' : '#2a2a2a'}`,
          background: dragOver ? 'rgba(245,200,66,0.04)' : 'transparent',
          padding: '12px', transition: 'all 0.15s',
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          {slots.map((src, i) => (
            src ? (
              <div key={i} style={{ position: 'relative', aspectRatio: '1 / 1', background: '#0a0a0a', border: '1px solid #1f1f1f', overflow: 'hidden' }}>
                {isPdfUrl(src) ? (
                  <div style={{
                    width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
                    alignItems: 'center', justifyContent: 'center', gap: '6px',
                    background: 'linear-gradient(135deg, #1a1a1a 0%, #0a0a0a 100%)',
                  }}>
                    <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '32px', color: '#ef4444', letterSpacing: '0.06em' }}>PDF</span>
                    <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px', letterSpacing: '0.18em', color: '#666' }}>DOCUMENT</span>
                  </div>
                ) : (
                  <img src={src} alt={`Photo ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                )}
                {i === 0 && (
                  <span style={{
                    position: 'absolute', top: '6px', left: '6px',
                    fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '9px',
                    letterSpacing: '0.18em', color: '#000', background: '#f5c842', padding: '3px 6px',
                  }}>COVER</span>
                )}
                <div style={{ position: 'absolute', top: '6px', right: '6px', display: 'flex', gap: '4px' }}>
                  {i > 0 && (
                    <button
                      type="button"
                      onClick={() => makeCover(i)}
                      title="Make cover"
                      style={{
                        width: '22px', height: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: 'rgba(0,0,0,0.7)', border: '1px solid #2a2a2a', color: '#f5c842',
                        cursor: 'pointer', fontSize: '11px', lineHeight: 1, padding: 0,
                      }}
                    >★</button>
                  )}
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    title="Remove"
                    style={{
                      width: '22px', height: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: 'rgba(0,0,0,0.7)', border: '1px solid #2a2a2a', color: '#ef4444',
                      cursor: 'pointer', fontSize: '14px', lineHeight: 1, padding: 0,
                    }}
                  >×</button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                key={i}
                onClick={() => inputRef.current?.click()}
                style={{
                  aspectRatio: '1 / 1', background: '#0a0a0a', border: '1px dashed #2a2a2a',
                  cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: '6px', padding: '8px', transition: 'all 0.15s', color: '#555',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#f5c842'; e.currentTarget.style.background = 'rgba(245,200,66,0.04)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#2a2a2a'; e.currentTarget.style.background = '#0a0a0a'; }}
              >
                <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '26px', color: '#3a3a3a', lineHeight: 1 }}>+</span>
                <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.18em' }}>
                  {i === 0 ? 'COVER' : 'ADD'}
                </span>
              </button>
            )
          ))}
        </div>

        <div style={{ marginTop: '12px', textAlign: 'center', fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#444' }}>
          Drop images / PDFs here or click a slot to browse
        </div>
      </div>

      {UPLOADCARE_PUBLIC_KEY && photos.length < MAX_PHOTOS && (
        <div style={{ marginTop: '12px' }}>
          <FileUploaderRegular
            pubkey={UPLOADCARE_PUBLIC_KEY}
            multiple
            multipleMax={MAX_PHOTOS - photos.length}
            sourceList="local, url, camera, dropbox, gdrive"
            imgOnly={false}
            accept="image/*,application/pdf"
            onFileUploadSuccess={(event) => {
              // Uploadcare's bare cdnUrl is `https://ucarecdn.com/<uuid>/` — no
              // file extension. Append the original filename so the URL ends in
              // `.pdf` / `.jpg` etc., which (a) lets isPdfUrl() detect type from
              // the URL alone and (b) makes the CDN serve a friendly Content-
              // Disposition filename on download.
              const baseUrl = event?.cdnUrl;
              if (!baseUrl) return;
              const name = event?.name || event?.fileInfo?.originalFilename || '';
              const url = baseUrl.endsWith('/') && name ? `${baseUrl}${name}` : baseUrl;
              addUploadcareUrls([url]);
            }}
          />
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
      />
    </div>
  );
}

// ── Step 3: Pricing & Timing ──
function StepPricing({ form, onChange, photos, onPhotosChange }) {
  const isForward = form.auction_type === 'forward';
  const isReverse = form.auction_type === 'reverse';
  const isSealed = form.auction_type === 'sealed_bid';
  const isDutch = form.auction_type === 'dutch';

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: '32px', alignItems: 'flex-start' }}>
      <div style={{ minWidth: 0 }}>
      <div style={{ background: 'rgba(245,200,66,0.06)', border: '1px solid rgba(245,200,66,0.15)', padding: '12px 16px', marginBottom: '24px' }}>
        <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.12em', color: '#f5c842' }}>
          FORMAT: {AUCTION_TYPES.find(t => t.key === form.auction_type)?.label}
        </span>
      </div>

      <div style={{ display: 'flex', gap: '16px' }}>
        {(isForward || isSealed) && (
          <div style={{ flex: 1 }}>
            <Field label="Starting Price (₹) *">
              <input type="number" min="1" step="1" value={form.starting_price} onChange={e => onChange('starting_price', e.target.value)}
                style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
            </Field>
          </div>
        )}
        {isDutch && (
          <div style={{ flex: 1 }}>
            <Field label="Starting Price (₹) *">
              <input type="number" min="1" step="1" value={form.starting_price} onChange={e => onChange('starting_price', e.target.value)}
                style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
            </Field>
          </div>
        )}
        {isDutch && (
          <div style={{ flex: 1 }}>
            <Field label="Floor Price (₹) *">
              <input type="number" min="1" step="1" value={form.floor_price} onChange={e => onChange('floor_price', e.target.value)}
                style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
            </Field>
          </div>
        )}
        {isReverse && (
          <div style={{ flex: 1 }}>
            <Field label="Ceiling Price (₹)">
              <input type="number" min="1" step="1" value={form.ceiling_price} onChange={e => onChange('ceiling_price', e.target.value)}
                placeholder="Max you'd pay" style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
            </Field>
          </div>
        )}
      </div>

      {(isForward || isSealed) && (
        <Field label="Reserve Price (₹) — optional">
          <input type="number" min="1" step="1" value={form.reserve_price} onChange={e => onChange('reserve_price', e.target.value)}
            placeholder="Minimum to sell" style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
        </Field>
      )}

      {isForward && (
        <Field label="Bid Increment (₹)">
          <input type="number" min="1" step="1" value={form.increment_amount} onChange={e => onChange('increment_amount', e.target.value)}
            style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
        </Field>
      )}

      {isDutch && (
        <div style={{ display: 'flex', gap: '16px' }}>
          <div style={{ flex: 1 }}>
            <Field label="Decrement Amount (₹)">
              <input type="number" min="1" step="1" value={form.decrement_amount} onChange={e => onChange('decrement_amount', e.target.value)}
                style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
            </Field>
          </div>
          <div style={{ flex: 1 }}>
            <Field label="Decrement Every (seconds)">
              <input type="number" min="30" step="1" value={form.decrement_interval_seconds} onChange={e => onChange('decrement_interval_seconds', e.target.value)}
                style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
            </Field>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '16px' }}>
        <div style={{ flex: 1 }}>
          <Field label="Duration (minutes)">
            <input type="number" min="5" max="10080" step="1" value={form.duration_minutes} onChange={e => onChange('duration_minutes', e.target.value)}
              style={inputStyle} onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
          </Field>
        </div>
        <div style={{ flex: 1 }}>
          <Field label="Schedule Start — optional">
            <input type="datetime-local" value={form.start_time} onChange={e => onChange('start_time', e.target.value)}
              style={{ ...inputStyle, colorScheme: 'dark' }}
              onFocus={e => e.target.style.borderColor = '#f5c842'} onBlur={e => e.target.style.borderColor = '#2a2a2a'} />
          </Field>
        </div>
      </div>
      </div>

      <div>
        <PhotoUploader photos={photos} onChange={onPhotosChange} />
      </div>
    </div>
  );
}

// ── Step 4: Review ──
function StepReview({ form }) {
  const typeInfo = AUCTION_TYPES.find(t => t.key === form.auction_type);
  return (
    <div>
      <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#555', marginBottom: '24px' }}>
        Review your listing before publishing. It will be saved as a draft first — you can open it manually.
      </p>
      <div style={{ background: '#0d0d0d', border: '1px solid #1f1f1f', padding: '24px', marginBottom: '16px' }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', letterSpacing: '0.05em', color: '#fff', marginBottom: '4px' }}>{form.title || 'Untitled'}</div>
        {form.description && (
          <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#555', marginBottom: '16px', lineHeight: '1.5' }}>{form.description}</div>
        )}
        {form.photos?.length > 0 && (
          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
            {form.photos.map((src, i) => (
              <div key={i} style={{ position: 'relative', width: '80px', height: '80px', background: '#0a0a0a', border: '1px solid #1f1f1f', overflow: 'hidden' }}>
                {isPdfUrl(src) ? (
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Bebas Neue', sans-serif", fontSize: '18px', color: '#ef4444' }}>PDF</div>
                ) : (
                  <img src={uploadcareThumb(src, 160)} alt={`Photo ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                )}
                {i === 0 && (
                  <span style={{
                    position: 'absolute', top: '4px', left: '4px',
                    fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '8px',
                    letterSpacing: '0.18em', color: '#000', background: '#f5c842', padding: '2px 5px',
                  }}>COVER</span>
                )}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '16px' }}>
          {[
            { label: 'Format', value: typeInfo?.label },
            { label: 'Category', value: form.category },
            { label: 'Condition', value: CONDITION_LABELS[form.condition] },
            { label: 'Visibility', value: form.visibility.charAt(0).toUpperCase() + form.visibility.slice(1) },
            { label: 'Duration', value: `${form.duration_minutes} min` },
            form.starting_price ? { label: 'Starting Price', value: `₹${parseFloat(form.starting_price).toFixed(2)}` } : null,
            form.floor_price ? { label: 'Floor Price', value: `₹${parseFloat(form.floor_price).toFixed(2)}` } : null,
            form.reserve_price ? { label: 'Reserve Price', value: `₹${parseFloat(form.reserve_price).toFixed(2)}` } : null,
            form.ceiling_price ? { label: 'Ceiling Price', value: `₹${parseFloat(form.ceiling_price).toFixed(2)}` } : null,
          ].filter(Boolean).map(row => (
            <div key={row.label}>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '10px', letterSpacing: '0.12em', color: '#444', marginBottom: '3px' }}>{row.label.toUpperCase()}</div>
              <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#ccc' }}>{row.value}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ background: 'rgba(245,200,66,0.05)', border: '1px solid rgba(245,200,66,0.15)', padding: '12px 16px' }}>
        <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#888', margin: 0 }}>
          Auction will be saved as a <strong style={{ color: '#f5c842' }}>DRAFT</strong>. Go to your listing to open it for bidding when ready.
        </p>
      </div>
    </div>
  );
}

// ── Stepper ──
const STEPS = ['ITEM DETAILS', 'CHOOSE ENGINE', 'PRICING', 'REVIEW'];

export default function CreateAuctionPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    title: '', description: '', category: 'other', condition: 'good',
    auction_type: 'forward', visibility: 'public',
    starting_price: '', increment_amount: '1', reserve_price: '',
    ceiling_price: '', floor_price: '', decrement_amount: '1',
    decrement_interval_seconds: '60', duration_minutes: '60', start_time: '',
    photos: [],
  });

  const onChange = (field, value) => setForm(f => ({ ...f, [field]: value }));
  const onPhotosChange = (photos) => setForm(f => ({ ...f, photos }));

  const validate = () => {
    if (step === 0 && !form.title.trim()) return 'Item title is required.';
    if (step === 2) {
      if (['forward', 'sealed_bid', 'dutch'].includes(form.auction_type) && !form.starting_price) return 'Starting price is required.';
      if (form.auction_type === 'dutch' && !form.floor_price) return 'Floor price is required for Dutch auctions.';
      if (form.auction_type === 'dutch' && parseFloat(form.floor_price) >= parseFloat(form.starting_price)) return 'Floor price must be less than starting price.';
      if (form.photos.length < MIN_PHOTOS) return `Please upload at least ${MIN_PHOTOS} photos.`;
      if (form.photos.length > MAX_PHOTOS) return `You can upload at most ${MAX_PHOTOS} photos.`;
    }
    return null;
  };

  const handleNext = () => {
    const err = validate();
    if (err) { setError(err); return; }
    setError('');
    setStep(s => s + 1);
  };

  const handleSubmit = async () => {
    setError('');
    setLoading(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description,
        category: form.category,
        condition: form.condition,
        auction_type: form.auction_type,
        visibility: form.visibility,
        duration_minutes: parseInt(form.duration_minutes, 10),
        increment_amount: parseFloat(form.increment_amount) || 1,
        decrement_amount: parseFloat(form.decrement_amount) || 1,
        decrement_interval_seconds: parseInt(form.decrement_interval_seconds, 10) || 60,
        photos: form.photos,
      };
      if (form.starting_price) payload.starting_price = parseFloat(form.starting_price);
      if (form.reserve_price) payload.reserve_price = parseFloat(form.reserve_price);
      if (form.ceiling_price) payload.ceiling_price = parseFloat(form.ceiling_price);
      if (form.floor_price) payload.floor_price = parseFloat(form.floor_price);
      if (form.start_time) payload.start_time = new Date(form.start_time).toISOString();

      const { data } = await api.post('/auctions', payload);
      navigate(`/auctions/${data.auction?.id || data.id}`);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to create auction. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout title="Create Auction">
      <div style={{ padding: '32px 40px', maxWidth: step === 2 ? '1080px' : '720px', transition: 'max-width 0.25s' }}>

        {/* Header */}
        <div style={{ marginBottom: '32px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <div style={{ width: '16px', height: '3px', background: '#f5c842' }} />
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '10px', letterSpacing: '0.2em', color: '#f5c842', textTransform: 'uppercase' }}>New Listing</span>
          </div>
          <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '42px', letterSpacing: '0.04em', color: '#fff', margin: 0 }}>CREATE AUCTION</h1>
        </div>

        {/* Step indicator */}
        <div style={{ display: 'flex', gap: '4px', marginBottom: '36px' }}>
          {STEPS.map((s, i) => (
            <div key={s} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{
                height: '3px',
                background: i < step ? '#f5c842' : i === step ? '#f5c842' : '#1f1f1f',
                opacity: i === step ? 1 : i < step ? 0.6 : 1,
              }} />
              <span style={{
                fontFamily: "'Barlow Condensed', sans-serif", fontSize: '10px', letterSpacing: '0.1em',
                color: i === step ? '#f5c842' : i < step ? '#555' : '#2a2a2a',
              }}>{s}</span>
            </div>
          ))}
        </div>

        {/* Error */}
        {error && (
          <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '12px 16px', marginBottom: '24px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444' }}>
            {error}
          </div>
        )}

        {/* Step content */}
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.25 }}
          >
            {step === 0 && <StepDetails form={form} onChange={onChange} />}
            {step === 1 && <StepEngine form={form} onChange={onChange} />}
            {step === 2 && <StepPricing form={form} onChange={onChange} photos={form.photos} onPhotosChange={onPhotosChange} />}
            {step === 3 && <StepReview form={form} />}
          </motion.div>
        </AnimatePresence>

        {/* Navigation */}
        <div style={{ display: 'flex', gap: '12px', marginTop: '32px' }}>
          {step > 0 && (
            <Button variant="secondary" onClick={() => { setError(''); setStep(s => s - 1); }} style={{ fontSize: '16px', padding: '13px 28px' }}>
              ← BACK
            </Button>
          )}
          <div style={{ flex: 1 }} />
          {step < STEPS.length - 1 ? (
            <Button onClick={handleNext} style={{ fontSize: '16px', padding: '13px 36px' }}>
              CONTINUE TO {STEPS[step + 1]} →
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={loading} style={{ fontSize: '16px', padding: '13px 36px' }}>
              {loading ? 'PUBLISHING...' : 'PUBLISH AUCTION'}
            </Button>
          )}
        </div>
      </div>
    </Layout>
  );
}
