import React, { useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

// Use a CDN-hosted worker pinned to the exact pdfjs-dist version that
// react-pdf shipped with. This avoids the version-mismatch error where the
// worker speaks a different protocol than the main bundle.
pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

// Cache the PDF byte response across re-renders so flipping pages doesn't
// re-fetch from Uploadcare each time.
const documentOptions = {
  cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjs.version}/cmaps/`,
  cMapPacked: true,
};

// Cap the in-page preview at the first N pages of any PDF. Sellers can still
// upload longer documents — buyers just see the first few pages here.
const MAX_PREVIEW_PAGES = 3;

export default function PdfPreview({ url, onMissing }) {
  const containerRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [numPages, setNumPages] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  // Measure the container so the rendered page fills it.
  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => { setPage(1); setError(''); }, [url]);

  if (!url) return null;

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%', height: '100%',
        background: '#1f1f1f',
        overflow: 'auto', position: 'relative',
        display: 'flex', flexDirection: 'column', alignItems: 'center',
      }}
    >
      <Document
        file={url}
        options={documentOptions}
        onLoadSuccess={({ numPages: n }) => setNumPages(n)}
        onLoadError={(err) => {
          setError(err?.message || 'Could not load PDF');
          if (typeof onMissing === 'function') onMissing(err);
        }}
        loading={
          <div style={{ padding: '40px 20px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888' }}>
            Loading PDF…
          </div>
        }
        error={
          <div style={{ padding: '40px 20px', textAlign: 'center', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444' }}>
            Couldn’t render this PDF. Try the download link below.
          </div>
        }
      >
        {width > 0 && (
          <Page
            pageNumber={page}
            width={width}
            renderAnnotationLayer={false}
            renderTextLayer={false}
          />
        )}
      </Document>

      {numPages > 1 && !error && (() => {
        const visiblePages = Math.min(numPages, MAX_PREVIEW_PAGES);
        const truncated = numPages > MAX_PREVIEW_PAGES;
        return (
          <div style={{
            position: 'sticky', bottom: 0, alignSelf: 'stretch',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px',
            padding: '8px 12px', background: 'rgba(0,0,0,0.78)',
            borderTop: '1px solid #2a2a2a',
          }}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              style={pagerBtnStyle(page <= 1)}
            >‹ PREV</button>
            <span style={{
              fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700,
              fontSize: '11px', letterSpacing: '0.16em', color: '#f5c842',
            }}>
              PAGE {page} / {visiblePages}
              {truncated && (
                <span style={{ color: '#888', marginLeft: '8px' }}>
                  (preview of {numPages})
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(visiblePages, p + 1))}
              disabled={page >= visiblePages}
              style={pagerBtnStyle(page >= visiblePages)}
            >NEXT ›</button>
          </div>
        );
      })()}
    </div>
  );
}

function pagerBtnStyle(disabled) {
  return {
    background: 'transparent',
    border: '1px solid #2a2a2a',
    color: disabled ? '#444' : '#f5c842',
    fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700,
    fontSize: '11px', letterSpacing: '0.14em',
    padding: '6px 12px',
    cursor: disabled ? 'not-allowed' : 'pointer',
  };
}
