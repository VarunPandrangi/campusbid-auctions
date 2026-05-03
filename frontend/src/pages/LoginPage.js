import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';
import { FallingPattern } from '../components/FallingPattern';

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
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.detail || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden' }}>

      {/* Animated background (matches landing page) */}
      <div style={{ position: 'absolute', inset: 0, zIndex: 0 }}>
        <FallingPattern
          color="rgba(239, 68, 68, 0.4)"
          backgroundColor="transparent"
          duration={150}
          blurIntensity="1px"
          density={1}
          className="h-full w-full"
        />
      </div>
      <div style={{
        position: 'absolute', inset: 0, zIndex: 1,
        background: 'radial-gradient(ellipse 100% 60% at 50% 110%, #0a0a0a 0%, transparent 70%)',
        pointerEvents: 'none',
      }} />

      {/* Navbar */}
      <div style={{ position: 'relative', zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 40px', borderBottom: '1px solid #1f1f1f' }}>
        <Link to="/" style={{ textDecoration: 'none' }}>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '26px', letterSpacing: '0.08em', color: '#ffffff' }}>
            CAMPUS<span style={{ color: '#ef4444' }}>BID</span>
          </span>
        </Link>
        <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 600, fontSize: '14px', letterSpacing: '0.12em', color: '#888' }}>
          NEW HERE?{' '}
          <Link to="/register" style={{ color: '#f5c842', textDecoration: 'none' }}>CREATE AN ACCOUNT</Link>
        </span>
      </div>

      {/* Main */}
      <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 24px' }}>
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          style={{ width: '100%', maxWidth: '420px' }}
        >
          {/* Card */}
          <div style={{
            background: 'rgba(10, 10, 10, 0.78)', backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid #1f1f1f', padding: '36px 32px',
          }}>
            {/* Header */}
            <div style={{ marginBottom: '32px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
                <div style={{ width: '22px', height: '4px', background: '#ef4444' }} />
                <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.2em', color: '#ef4444', textTransform: 'uppercase' }}>
                  Student Portal
                </span>
              </div>
              <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '56px', letterSpacing: '0.04em', color: '#ffffff', margin: 0, lineHeight: 1 }}>
                SIGN IN
              </h1>
              <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#888', marginTop: '10px' }}>
                Welcome back. Enter your credentials to continue.
              </p>
            </div>

            {/* Error */}
            {error && (
              <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '12px 16px', marginBottom: '20px', fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#ef4444' }}>
                {error}
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div>
                <label style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.15em', color: '#aaa', textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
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
                    fontFamily: "'Barlow', sans-serif", fontSize: '15px', padding: '13px 16px',
                    outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
                  }}
                  onFocus={e => e.target.style.borderColor = '#ef4444'}
                  onBlur={e => e.target.style.borderColor = '#2a2a2a'}
                />
              </div>

              <div>
                <label style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.15em', color: '#aaa', textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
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
                    fontFamily: "'Barlow', sans-serif", fontSize: '15px', padding: '13px 16px',
                    outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
                  }}
                  onFocus={e => e.target.style.borderColor = '#ef4444'}
                  onBlur={e => e.target.style.borderColor = '#2a2a2a'}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Link to="/forgot-password" style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '13px', letterSpacing: '0.1em', color: '#888', textDecoration: 'none' }}
                  onMouseEnter={e => e.target.style.color = '#f5c842'}
                  onMouseLeave={e => e.target.style.color = '#888'}
                >
                  FORGOT PASSWORD?
                </Link>
              </div>

              <Button
                type="submit"
                size="lg"
                fullWidth
                disabled={loading}
                style={{ fontSize: '20px', marginTop: '4px' }}
              >
                {loading ? 'SIGNING IN...' : 'SIGN IN'}
              </Button>
            </form>

            {/* Divider */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', margin: '28px 0' }}>
              <div style={{ flex: 1, height: '1px', background: '#1f1f1f' }} />
              <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '12px', letterSpacing: '0.15em', color: '#666' }}>OR</span>
              <div style={{ flex: 1, height: '1px', background: '#1f1f1f' }} />
            </div>

            <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#888', textAlign: 'center', margin: 0 }}>
              Don't have an account?{' '}
              <Link to="/register" style={{ color: '#ef4444', fontWeight: 600, textDecoration: 'none' }}>
                Register here
              </Link>
            </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
