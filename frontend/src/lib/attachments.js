import React from 'react';

// Small helpers for detecting and rendering auction attachments (image vs PDF).
// The auction `photos` array stores either Uploadcare CDN URLs, generic http(s)
// URLs, or `data:image/...` / `data:application/pdf` data URLs.

export function isPdfUrl(src) {
  if (!src || typeof src !== 'string') return false;
  if (src.startsWith('data:application/pdf')) return true;
  // Uploadcare URLs typically look like https://ucarecdn.com/<uuid>/<filename>.pdf
  // — so check the path portion (before any query string).
  const path = src.split('?')[0].toLowerCase();
  return path.endsWith('.pdf');
}

export function isImageUrl(src) {
  if (!src || typeof src !== 'string') return false;
  if (src.startsWith('data:image/')) return true;
  const path = src.split('?')[0].toLowerCase();
  return /\.(jpe?g|png|webp|gif|avif|svg)$/.test(path);
}

// For Uploadcare CDN URLs, append `-/preview/` operation to get a rasterized
// preview thumbnail (works for PDFs too — Uploadcare auto-rasterizes the first
// page). Falls back to the raw URL for non-Uploadcare hosts.
export function uploadcareThumb(src, size = 480) {
  if (!src || typeof src !== 'string') return src;
  if (!src.includes('ucarecdn.com')) return src;
  const trimmed = src.replace(/\/$/, '');
  return `${trimmed}/-/preview/${size}x${size}/`;
}

// Tiny visual placeholder for "this attachment is a PDF". Use as the contents of
// a fixed-size box where you'd otherwise render <img>.
export function PdfTile({ small = false }) {
  return (
    <div style={{
      width: '100%', height: '100%',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: small ? '2px' : '6px',
      background: 'linear-gradient(135deg, #1a1a1a 0%, #0a0a0a 100%)',
    }}>
      <span style={{
        fontFamily: "'Bebas Neue', sans-serif",
        fontSize: small ? '20px' : '32px',
        color: '#ef4444', letterSpacing: '0.06em',
      }}>PDF</span>
      {!small && (
        <span style={{
          fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700,
          fontSize: '9px', letterSpacing: '0.18em', color: '#666',
        }}>DOCUMENT</span>
      )}
    </div>
  );
}
