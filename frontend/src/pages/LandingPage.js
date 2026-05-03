import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FallingPattern } from '../components/FallingPattern';

export default function LandingPage() {
  const navigate = useNavigate();

  return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', width: '100%', overflow: 'hidden', position: 'relative' }}>

      {/* Animated background */}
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

      {/* Dark vignette at bottom */}
      <div style={{
        position: 'absolute', inset: 0, zIndex: 1,
        background: 'radial-gradient(ellipse 100% 60% at 50% 110%, #0a0a0a 0%, transparent 70%)',
        pointerEvents: 'none',
      }} />

      {/* Navbar */}
      <div style={{ position: 'relative', zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 40px', borderBottom: '1px solid #1f1f1f' }}>
        <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '24px', letterSpacing: '0.08em', color: '#ffffff' }}>
          CAMPUS<span style={{ color: '#ef4444' }}>BID</span>
        </span>
        <nav style={{ display: 'flex', alignItems: 'center', gap: '32px' }}>
          {['AUCTIONS', 'DASHBOARD', 'CREATE'].map(item => (
            <span key={item} style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.12em', color: '#999', cursor: 'pointer' }}
              onMouseEnter={e => e.target.style.color = '#fff'}
              onMouseLeave={e => e.target.style.color = '#999'}
            >{item}</span>
          ))}
        </nav>
        <button
          onClick={() => navigate('/login')}
          style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.12em', color: '#fff', background: 'transparent', border: '1px solid #333', padding: '8px 20px', cursor: 'pointer' }}
          onMouseEnter={e => e.target.style.borderColor = '#ef4444'}
          onMouseLeave={e => e.target.style.borderColor = '#333'}
        >
          SIGN IN
        </button>
      </div>

      {/* Hero */}
      <div style={{ position: 'relative', zIndex: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(100vh - 65px)', padding: '0 24px', textAlign: 'center' }}>
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          style={{ maxWidth: '700px' }}
        >
          {/* Yellow accent bar above title like in screenshot */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '28px', height: '6px', background: '#f5c842' }} />
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '12px', letterSpacing: '0.2em', color: '#f5c842', textTransform: 'uppercase' }}>
              Student Marketplace
            </span>
          </div>

          {/* Main headline */}
          <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 'clamp(64px, 10vw, 110px)', lineHeight: 0.95, letterSpacing: '0.04em', color: '#ffffff', margin: '0 0 8px 0' }}>
            CAMPUS
          </h1>
          <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 'clamp(64px, 10vw, 110px)', lineHeight: 0.95, letterSpacing: '0.04em', color: '#ef4444', margin: '0 0 24px 0' }}>
            EXCHANGE
          </h1>

          {/* Subheading */}
          <p style={{ fontFamily: "'Barlow', sans-serif", fontSize: '16px', fontWeight: 400, color: '#888', lineHeight: 1.7, maxWidth: '480px', margin: '0 auto 40px auto' }}>
            Buy and sell textbooks, electronics, and services through live, competitive auctions — built for students, by students.
          </p>

          {/* CTA buttons — matching screenshot style */}
          <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <button
              onClick={() => navigate('/register')}
              style={{
                fontFamily: "'Bebas Neue', sans-serif",
                fontSize: '18px',
                letterSpacing: '0.1em',
                color: '#000',
                background: '#f5c842',
                border: 'none',
                padding: '14px 40px',
                cursor: 'pointer',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => e.target.style.background = '#f0b800'}
              onMouseLeave={e => e.target.style.background = '#f5c842'}
            >
              GET STARTED
            </button>
            <button
              onClick={() => navigate('/login')}
              style={{
                fontFamily: "'Bebas Neue', sans-serif",
                fontSize: '18px',
                letterSpacing: '0.1em',
                color: '#ffffff',
                background: 'transparent',
                border: '2px solid #ffffff',
                padding: '14px 40px',
                cursor: 'pointer',
                transition: 'border-color 0.15s, color 0.15s',
              }}
              onMouseEnter={e => { e.target.style.borderColor = '#ef4444'; e.target.style.color = '#ef4444'; }}
              onMouseLeave={e => { e.target.style.borderColor = '#ffffff'; e.target.style.color = '#ffffff'; }}
            >
              SIGN IN
            </button>
          </div>
        </motion.div>
      </div>

      {/* Bottom bar */}
      <div style={{ position: 'relative', zIndex: 10, borderTop: '1px solid #1f1f1f', padding: '16px 40px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: '11px', letterSpacing: '0.15em', color: '#444', textTransform: 'uppercase' }}>
          Real-time auctions · Anti-sniping protection · Multi-university marketplace
        </span>
      </div>
    </div>
  );
}
