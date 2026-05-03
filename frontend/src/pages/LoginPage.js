import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/my-bids');
    } catch (err) {
      setError(err.response?.data?.detail || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', display: 'flex', flexDirection: 'column' }}>

      {/* Navbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 40px', borderBottom: '1px solid #1f1f1f' }}>
        <Link to="/" style={{ textDecoration: 'none' }}>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', letterSpacing: '0.08em', color: '#ffffff' }}>
            CAMPUS<span style={{ color: '#ef4444' }}>BID</span>
          </span>
        </Link>
        <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 600, fontSize: '13px', letterSpacing: '0.12em', color: '#666' }}>
          NEW HERE?{' '}
          <Link to="/register" style={{ color: '#f5c842', textDecoration: 'none' }}>CREATE AN ACCOUNT</Link>
        </span>
      </div>

      {/* Main */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 24px' }}>
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          style={{ width: '100%', maxWidth: '420px' }}
        >
          {/* Header */}
          <div style={{ marginBottom: '36px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div style={{ width: '20px', height: '4px', background: '#ef4444' }} />
              <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.2em', color: '#ef4444', textTransform: 'uppercase' }}>
                Student Portal
              </span>
            </div>
            <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '52px', letterSpacing: '0.04em', color: '#ffffff', margin: 0, lineHeight: 1 }}>
              SIGN IN
            </h1>
            <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#666', marginTop: '8px' }}>
              Welcome back. Enter your credentials to continue.
            </p>
          </div>

          {/* Error */}
          {error && (
            <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '12px 16px', marginBottom: '20px', fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#ef4444' }}>
              {error}
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.15em', color: '#888', textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                placeholder="you@university.edu"
                style={{
                  width: '100%', background: '#111', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '12px 16px',
                  outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
                }}
                onFocus={e => e.target.style.borderColor = '#ef4444'}
                onBlur={e => e.target.style.borderColor = '#2a2a2a'}
              />
            </div>

            <div>
              <label style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '11px', letterSpacing: '0.15em', color: '#888', textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                placeholder="••••••••"
                style={{
                  width: '100%', background: '#111', border: '1px solid #2a2a2a', color: '#fff',
                  fontFamily: "'Barlow', sans-serif", fontSize: '14px', padding: '12px 16px',
                  outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
                }}
                onFocus={e => e.target.style.borderColor = '#ef4444'}
                onBlur={e => e.target.style.borderColor = '#2a2a2a'}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Link to="/forgot-password" style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '12px', letterSpacing: '0.1em', color: '#555', textDecoration: 'none' }}
                onMouseEnter={e => e.target.style.color = '#f5c842'}
                onMouseLeave={e => e.target.style.color = '#555'}
              >
                FORGOT PASSWORD?
              </Link>
            </div>

            <button
              type="submit"
              disabled={loading}
              style={{
                fontFamily: "'Bebas Neue', sans-serif", fontSize: '20px', letterSpacing: '0.1em',
                color: '#000', background: loading ? '#555' : '#f5c842', border: 'none',
                padding: '14px', cursor: loading ? 'not-allowed' : 'pointer',
                transition: 'background 0.15s', marginTop: '4px',
              }}
              onMouseEnter={e => { if (!loading) e.target.style.background = '#f0b800'; }}
              onMouseLeave={e => { if (!loading) e.target.style.background = '#f5c842'; }}
            >
              {loading ? 'SIGNING IN...' : 'SIGN IN'}
            </button>
          </form>

          {/* Divider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', margin: '28px 0' }}>
            <div style={{ flex: 1, height: '1px', background: '#1f1f1f' }} />
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.15em', color: '#444' }}>OR</span>
            <div style={{ flex: 1, height: '1px', background: '#1f1f1f' }} />
          </div>

          <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#555', textAlign: 'center', margin: 0 }}>
            Don't have an account?{' '}
            <Link to="/register" style={{ color: '#ef4444', fontWeight: 600, textDecoration: 'none' }}>
              Register here
            </Link>
          </p>
        </motion.div>
      </div>
    </div>
  );
}
