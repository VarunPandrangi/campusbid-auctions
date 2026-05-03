import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import api from '../lib/api';

export default function JoinAuctionPage() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) { setError('Please enter a join code.'); return; }
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post(`/auctions/join/${trimmed}`);
      const id = data.auction?.id || data.id;
      navigate(`/auctions/${id}`);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (err.response?.status === 404) setError('No auction found with that code. Check the code and try again.');
      else if (err.response?.status === 403) setError('Access denied. This auction may be closed or you may not be invited.');
      else setError(detail || 'Invalid code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', display: 'flex', flexDirection: 'column' }}>

      {/* Navbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 40px', borderBottom: '1px solid #1f1f1f' }}>
        <Link to="/" style={{ textDecoration: 'none' }}>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', letterSpacing: '0.08em', color: '#fff' }}>
            CAMPUS<span style={{ color: '#ef4444' }}>BID</span>
          </span>
        </Link>
        <Link to="/auctions" style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.12em', color: '#666', textDecoration: 'none' }}
          onMouseEnter={e => e.target.style.color = '#fff'}
          onMouseLeave={e => e.target.style.color = '#666'}
        >
          ← BACK TO AUCTIONS
        </Link>
      </div>

      {/* Main */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 24px' }}>
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          style={{ width: '100%', maxWidth: '440px' }}
        >
          {/* Header */}
          <div style={{ marginBottom: '36px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div style={{ width: '20px', height: '4px', background: '#f5c842' }} />
              <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.2em', color: '#f5c842', textTransform: 'uppercase' }}>
                Private Access
              </span>
            </div>
            <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '52px', letterSpacing: '0.04em', color: '#fff', margin: 0, lineHeight: 1 }}>
              JOIN SESSION
            </h1>
            <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#555', marginTop: '8px' }}>
              Enter the clearance key shared by the auction creator.
            </p>
          </div>

          {/* Error */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', padding: '14px 16px', marginBottom: '20px' }}
            >
              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.18em', color: '#ef4444', flexShrink: 0, paddingTop: '2px' }}>ERROR</span>
                <span style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444', lineHeight: '1.4' }}>{error}</span>
              </div>
            </motion.div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{
                fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px',
                letterSpacing: '0.15em', color: '#888', textTransform: 'uppercase',
                display: 'block', marginBottom: '8px',
              }}>
                Clearance Key
              </label>
              <input
                type="text"
                value={code}
                onChange={e => { setCode(e.target.value.toUpperCase()); if (error) setError(''); }}
                placeholder="e.g. ABC123"
                autoCapitalize="characters"
                autoComplete="off"
                style={{
                  width: '100%', background: '#111', border: `1px solid ${error ? 'rgba(239,68,68,0.5)' : '#2a2a2a'}`,
                  color: '#fff', fontFamily: 'monospace', fontSize: '20px', letterSpacing: '0.15em',
                  padding: '16px 18px', outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
                  textTransform: 'uppercase',
                }}
                onFocus={e => { if (!error) e.target.style.borderColor = '#f5c842'; }}
                onBlur={e => { if (!error) e.target.style.borderColor = '#2a2a2a'; }}
              />
              <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '11px', color: '#444', marginTop: '6px' }}>
                Case-insensitive. Codes are shared by the auction creator.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || !code.trim()}
              style={{
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.1em',
                color: '#000',
                background: loading || !code.trim() ? '#555' : '#f5c842',
                border: 'none', padding: '16px', cursor: loading || !code.trim() ? 'not-allowed' : 'pointer',
                transition: 'background 0.15s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
              }}
              onMouseEnter={e => { if (!loading && code.trim()) e.target.style.background = '#f0b800'; }}
              onMouseLeave={e => { if (!loading && code.trim()) e.target.style.background = '#f5c842'; }}
            >
              {loading ? 'JOINING...' : 'JOIN AUCTION →'}
            </button>
          </form>

          {/* Divider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', margin: '28px 0' }}>
            <div style={{ flex: 1, height: '1px', background: '#1a1a1a' }} />
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.15em', color: '#333' }}>OR</span>
            <div style={{ flex: 1, height: '1px', background: '#1a1a1a' }} />
          </div>

          <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#444', textAlign: 'center' }}>
            Browse public auctions?{' '}
            <Link to="/auctions" style={{ color: '#f5c842', textDecoration: 'none', fontWeight: 600 }}>
              View Live Auctions
            </Link>
          </p>
        </motion.div>
      </div>
    </div>
  );
}
