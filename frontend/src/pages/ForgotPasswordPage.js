import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../lib/api';
import Button from '../components/Button';
import { FallingPattern } from '../components/FallingPattern';

const inputStyle = {
  width: '100%', background: '#111', border: '1px solid #2a2a2a', color: '#fff',
  fontFamily: "'Barlow', sans-serif", fontSize: '15px', padding: '13px 16px',
  outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
};

const labelStyle = {
  fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px',
  letterSpacing: '0.15em', color: '#aaa', textTransform: 'uppercase',
  display: 'block', marginBottom: '8px',
};

// Step 1 — enter email, get reset token back
function RequestStep({ onToken }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/auth/password-reset/request', { email });
      if (data.reset_token) {
        // Token returned directly (email not configured) — pass it to next step
        onToken(email, data.reset_token);
      } else {
        // Email not found — backend returns same message for security
        setError('No account found with that email address.');
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Something went wrong. Try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      key="request"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.4 }}
    >
      <div style={{ marginBottom: '32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
          <div style={{ width: '22px', height: '4px', background: '#ef4444' }} />
          <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.2em', color: '#ef4444', textTransform: 'uppercase' }}>
            Account Recovery
          </span>
        </div>
        <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '56px', letterSpacing: '0.04em', color: '#ffffff', margin: 0, lineHeight: 1 }}>
          RESET PASSWORD
        </h1>
        <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#888', marginTop: '10px' }}>
          Enter your account email to receive a reset token.
        </p>
      </div>

      {error && (
        <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '12px 16px', marginBottom: '20px', fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#ef4444' }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div>
          <label style={labelStyle}>Email Address</label>
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
            placeholder="you@university.edu"
            style={inputStyle}
            onFocus={e => e.target.style.borderColor = '#ef4444'}
            onBlur={e => e.target.style.borderColor = '#2a2a2a'}
          />
        </div>

        <Button type="submit" size="lg" fullWidth disabled={loading} style={{ fontSize: '20px' }}>
          {loading ? 'SENDING...' : 'SEND RESET TOKEN'}
        </Button>
      </form>
    </motion.div>
  );
}

// Step 2 — enter token (pre-filled) + new password
function ConfirmStep({ email, resetToken, onSuccess }) {
  const [token, setToken] = useState(resetToken);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    setLoading(true);
    try {
      await api.post('/auth/password-reset/confirm', { token, password });
      onSuccess();
    } catch (err) {
      setError(err.response?.data?.detail || 'Reset failed. The token may have expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      key="confirm"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.4 }}
    >
      <div style={{ marginBottom: '32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
          <div style={{ width: '22px', height: '4px', background: '#ef4444' }} />
          <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.2em', color: '#ef4444', textTransform: 'uppercase' }}>
            Account Recovery
          </span>
        </div>
        <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '56px', letterSpacing: '0.04em', color: '#ffffff', margin: 0, lineHeight: 1 }}>
          NEW PASSWORD
        </h1>
        <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#888', marginTop: '10px' }}>
          Token sent for <span style={{ color: '#f5c842' }}>{email}</span>. Set your new password below.
        </p>
      </div>

      {error && (
        <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '12px 16px', marginBottom: '20px', fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#ef4444' }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div>
          <label style={labelStyle}>Reset Token</label>
          <input
            type="text"
            value={token}
            onChange={e => setToken(e.target.value)}
            required
            placeholder="Paste your reset token"
            style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '13px', letterSpacing: '0.05em' }}
            onFocus={e => e.target.style.borderColor = '#ef4444'}
            onBlur={e => e.target.style.borderColor = '#2a2a2a'}
          />
          <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888', marginTop: '6px' }}>
            Token expires in 1 hour.
          </p>
        </div>

        <div>
          <label style={labelStyle}>New Password</label>
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            placeholder="Min 8 characters"
            style={inputStyle}
            onFocus={e => e.target.style.borderColor = '#ef4444'}
            onBlur={e => e.target.style.borderColor = '#2a2a2a'}
          />
        </div>

        <div>
          <label style={labelStyle}>Confirm New Password</label>
          <input
            type="password"
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            required
            placeholder="Repeat password"
            style={inputStyle}
            onFocus={e => e.target.style.borderColor = '#ef4444'}
            onBlur={e => e.target.style.borderColor = '#2a2a2a'}
          />
        </div>

        {/* Password strength */}
        {password && (
          <div style={{ display: 'flex', gap: '4px' }}>
            {[1, 2, 3, 4].map(i => (
              <div key={i} style={{
                flex: 1, height: '3px',
                background: password.length >= i * 3
                  ? (password.length >= 12 ? '#f5c842' : password.length >= 8 ? '#ef4444' : '#333')
                  : '#1f1f1f',
                transition: 'background 0.2s',
              }} />
            ))}
          </div>
        )}

        <Button type="submit" size="lg" fullWidth disabled={loading} style={{ fontSize: '20px' }}>
          {loading ? 'RESETTING...' : 'SET NEW PASSWORD'}
        </Button>
      </form>
    </motion.div>
  );
}

// Step 3 — success
function SuccessStep({ onLogin }) {
  return (
    <motion.div
      key="success"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
    >
      <div style={{ marginBottom: '32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
          <div style={{ width: '22px', height: '4px', background: '#f5c842' }} />
          <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.2em', color: '#f5c842', textTransform: 'uppercase' }}>
            Success
          </span>
        </div>
        <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '56px', letterSpacing: '0.04em', color: '#ffffff', margin: 0, lineHeight: 1 }}>
          PASSWORD RESET
        </h1>
        <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#888', marginTop: '10px' }}>
          Your password has been updated. You can now sign in with your new password.
        </p>
      </div>

      <div style={{ background: 'rgba(245,200,66,0.08)', border: '1px solid rgba(245,200,66,0.2)', padding: '20px', marginBottom: '24px' }}>
        <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#f5c842', margin: 0 }}>
          Password updated successfully
        </p>
      </div>

      <Button onClick={onLogin} size="lg" fullWidth style={{ fontSize: '20px' }}>
        GO TO SIGN IN
      </Button>
    </motion.div>
  );
}

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState('request'); // 'request' | 'confirm' | 'success'
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');

  const handleToken = (email, token) => {
    setEmail(email);
    setResetToken(token);
    setStep('confirm');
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
        <Link to="/login" style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '14px', letterSpacing: '0.12em', color: '#888', textDecoration: 'none' }}
          onMouseEnter={e => e.target.style.color = '#fff'}
          onMouseLeave={e => e.target.style.color = '#888'}
        >
          ← BACK TO SIGN IN
        </Link>
      </div>

      {/* Step indicator */}
      <div style={{ position: 'relative', zIndex: 10, display: 'flex', justifyContent: 'center', padding: '24px 0 0 0', gap: '8px' }}>
        {['request', 'confirm', 'success'].map((s, i) => (
          <div key={s} style={{
            width: '32px', height: '3px',
            background: step === s ? '#ef4444' : (
              (step === 'confirm' && i === 0) || (step === 'success' && i < 2) ? '#f5c842' : '#1f1f1f'
            ),
            transition: 'background 0.3s',
          }} />
        ))}
      </div>

      {/* Content */}
      <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 24px' }}>
        <div style={{ width: '100%', maxWidth: '440px' }}>
          <div style={{
            background: 'rgba(10, 10, 10, 0.78)', backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid #1f1f1f', padding: '36px 32px',
          }}>
            <AnimatePresence mode="wait">
              {step === 'request' && <RequestStep onToken={handleToken} />}
              {step === 'confirm' && <ConfirmStep email={email} resetToken={resetToken} onSuccess={() => setStep('success')} />}
              {step === 'success' && <SuccessStep onLogin={() => navigate('/login')} />}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
