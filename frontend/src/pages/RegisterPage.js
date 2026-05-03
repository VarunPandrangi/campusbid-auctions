import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import api from '../lib/api';
import Button from '../components/Button';
import { FallingPattern } from '../components/FallingPattern';

export default function RegisterPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ display_name: '', email: '', password: '', confirm_password: '', university_id: '' });
  const [autoAffiliated, setAutoAffiliated] = useState(null); // university name if auto-detected
  const [universities, setUniversities] = useState([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get('/tenants').then(r => setUniversities(r.data)).catch(() => {});
  }, []);

  const handle = field => e => {
    const value = e.target.value;
    setForm(f => ({ ...f, [field]: value }));
    // Auto-detect university from email domain as user types
    if (field === 'email') {
      const domain = value.split('@')[1];
      if (domain) {
        const match = universities.find(u => u.domain === domain);
        if (match) {
          setAutoAffiliated(match.name);
          setForm(f => ({ ...f, email: value, university_id: match.id }));
        } else {
          setAutoAffiliated(null);
        }
      } else {
        setAutoAffiliated(null);
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match.');
      return;
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      const payload = {
        email: form.email,
        password: form.password,
        display_name: form.display_name,
      };
      if (form.university_id) payload.university_id = form.university_id;
      const { data } = await api.post('/auth/register', payload);
      // Auto-verify using the token returned in the response
      // (email sending not yet configured on backend)
      if (data.verification_token) {
        await api.post('/auth/verify', { token: data.verification_token });
      }
      setSuccess('Account created and verified! You can now sign in.');
    } catch (err) {
      setError(err.response?.data?.detail || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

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
          ALREADY HAVE AN ACCOUNT?{' '}
          <Link to="/login" style={{ color: '#f5c842', textDecoration: 'none' }}>SIGN IN</Link>
        </span>
      </div>

      {/* Main */}
      <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 24px' }}>
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          style={{ width: '100%', maxWidth: '460px' }}
        >
          {/* Card wrapper for readability over animated background */}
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
              CREATE ACCOUNT
            </h1>
            <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#888', marginTop: '10px' }}>
              Join the campus auction marketplace. Free to use.
            </p>
          </div>

          {/* Success */}
          {success && (
            <div style={{ background: 'rgba(245,200,66,0.1)', border: '1px solid rgba(245,200,66,0.3)', padding: '16px', marginBottom: '20px' }}>
              <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '15px', color: '#f5c842', margin: '0 0 12px 0' }}>
                Account created and verified. You're ready to bid and sell.
              </p>
              <Button onClick={() => navigate('/login')}>
                GO TO SIGN IN
              </Button>
            </div>
          )}

          {/* Error */}
          {error && (
            <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '12px 16px', marginBottom: '20px', fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#ef4444' }}>
              {error}
            </div>
          )}

          {!success && (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

              <div>
                <label style={labelStyle}>Display Name</label>
                <input
                  type="text"
                  value={form.display_name}
                  onChange={handle('display_name')}
                  required
                  placeholder="Your name"
                  style={inputStyle}
                  onFocus={e => e.target.style.borderColor = '#ef4444'}
                  onBlur={e => e.target.style.borderColor = '#2a2a2a'}
                />
              </div>

              <div>
                <label style={labelStyle}>Email Address</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={handle('email')}
                  required
                  placeholder="you@university.edu"
                  style={inputStyle}
                  onFocus={e => e.target.style.borderColor = '#ef4444'}
                  onBlur={e => e.target.style.borderColor = '#2a2a2a'}
                />
                {autoAffiliated ? (
                  <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#f5c842', marginTop: '6px' }}>
                    Auto-affiliated with {autoAffiliated}
                  </p>
                ) : (
                  <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '13px', color: '#888', marginTop: '6px' }}>
                    Use your university email to auto-affiliate, or select below
                  </p>
                )}
              </div>

              {/* University dropdown — shown only if not auto-detected */}
              {!autoAffiliated && universities.length > 0 && (
                <div>
                  <label style={labelStyle}>University <span style={{ color: '#555', fontWeight: 400 }}>(optional)</span></label>
                  <select
                    value={form.university_id}
                    onChange={handle('university_id')}
                    style={{
                      ...inputStyle,
                      appearance: 'none', cursor: 'pointer',
                      color: form.university_id ? '#fff' : '#555',
                    }}
                    onFocus={e => e.target.style.borderColor = '#ef4444'}
                    onBlur={e => e.target.style.borderColor = '#2a2a2a'}
                  >
                    <option value="">Select your university</option>
                    {universities.map(u => (
                      <option key={u.id} value={u.id} style={{ background: '#111' }}>{u.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ display: 'flex', gap: '16px' }}>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>Password</label>
                  <input
                    type="password"
                    value={form.password}
                    onChange={handle('password')}
                    required
                    placeholder="Min 8 characters"
                    style={inputStyle}
                    onFocus={e => e.target.style.borderColor = '#ef4444'}
                    onBlur={e => e.target.style.borderColor = '#2a2a2a'}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>Confirm Password</label>
                  <input
                    type="password"
                    value={form.confirm_password}
                    onChange={handle('confirm_password')}
                    required
                    placeholder="Repeat password"
                    style={inputStyle}
                    onFocus={e => e.target.style.borderColor = '#ef4444'}
                    onBlur={e => e.target.style.borderColor = '#2a2a2a'}
                  />
                </div>
              </div>

              {/* Password strength indicator */}
              {form.password && (
                <div style={{ display: 'flex', gap: '4px' }}>
                  {[1,2,3,4].map(i => (
                    <div key={i} style={{
                      flex: 1, height: '3px',
                      background: form.password.length >= i * 3
                        ? (form.password.length >= 12 ? '#f5c842' : form.password.length >= 8 ? '#ef4444' : '#333')
                        : '#1f1f1f',
                      transition: 'background 0.2s',
                    }} />
                  ))}
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                fullWidth
                disabled={loading}
                style={{ fontSize: '20px', marginTop: '4px' }}
              >
                {loading ? 'CREATING ACCOUNT...' : 'CREATE ACCOUNT'}
              </Button>

              <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '12px', color: '#666', textAlign: 'center', margin: 0 }}>
                By registering you agree to our terms. Your university affiliation is detected automatically from your email domain.
              </p>
            </form>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', margin: '28px 0 0 0' }}>
            <div style={{ flex: 1, height: '1px', background: '#1f1f1f' }} />
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '12px', letterSpacing: '0.15em', color: '#666' }}>OR</span>
            <div style={{ flex: 1, height: '1px', background: '#1f1f1f' }} />
          </div>
          <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '14px', color: '#888', textAlign: 'center', marginTop: '20px' }}>
            Already have an account?{' '}
            <Link to="/login" style={{ color: '#ef4444', fontWeight: 600, textDecoration: 'none' }}>Sign in</Link>
          </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
