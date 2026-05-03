import React, { useState } from 'react';

/**
 * Shared action button used across CampusBid.
 * Pixel-style "lifted" surface with gradient + drop-line shadow + hover lift + pressed state.
 *
 * Variants:
 *   primary  — gold gradient (default CTA)
 *   secondary — dark glass with gold text, gold border
 *   danger    — red gradient (destructive)
 *   ghost     — minimal text with hover background (cancel-ish)
 *
 * Sizes:
 *   sm — compact pill (icons, quick-bid)
 *   md — default (forms, CTAs)
 *   lg — bigger (landing CTAs)
 *
 * All other props (onClick, disabled, type, etc.) pass through to the underlying <button>.
 * `style` is merged on top of the variant style so callsites can override (e.g. width: '100%').
 */
const PALETTES = {
  primary: {
    bgIdle: 'linear-gradient(180deg, #ffd24d 0%, #f5c842 55%, #d9a823 100%)',
    bgHover: 'linear-gradient(180deg, #ffdc66 0%, #f8cf52 55%, #e6b528 100%)',
    border: '#b88a14',
    lip: '#8a6510',
    glow: 'rgba(245, 200, 66, 0.18)',
    glowHover: 'rgba(245, 200, 66, 0.32)',
    text: '#0a0a0a',
    textDisabled: '#5c5c5c',
    bgDisabled: '#2a2a2a',
    borderDisabled: '#1a1a1a',
  },
  secondary: {
    bgIdle: 'linear-gradient(180deg, #1f1f1f 0%, #161616 100%)',
    bgHover: 'linear-gradient(180deg, #2a2a2a 0%, #1c1c1c 100%)',
    border: '#3a3a3a',
    lip: '#0a0a0a',
    glow: 'rgba(245, 200, 66, 0.06)',
    glowHover: 'rgba(245, 200, 66, 0.16)',
    text: '#f5c842',
    textDisabled: '#444',
    bgDisabled: '#141414',
    borderDisabled: '#222',
  },
  danger: {
    bgIdle: 'linear-gradient(180deg, #f87171 0%, #ef4444 55%, #b91c1c 100%)',
    bgHover: 'linear-gradient(180deg, #fb8a8a 0%, #f25555 55%, #c92626 100%)',
    border: '#7f1d1d',
    lip: '#4c0d0d',
    glow: 'rgba(239, 68, 68, 0.18)',
    glowHover: 'rgba(239, 68, 68, 0.34)',
    text: '#fff',
    textDisabled: '#5c5c5c',
    bgDisabled: '#2a1414',
    borderDisabled: '#3a1a1a',
  },
  ghost: {
    bgIdle: 'transparent',
    bgHover: '#1a1a1a',
    border: 'transparent',
    lip: 'transparent',
    glow: 'transparent',
    glowHover: 'transparent',
    text: '#888',
    textDisabled: '#3a3a3a',
    bgDisabled: 'transparent',
    borderDisabled: 'transparent',
  },
};

const SIZES = {
  sm: { padding: '7px 12px', fontSize: '12px', radius: '5px', gap: '6px' },
  md: { padding: '11px 16px', fontSize: '14px', radius: '6px', gap: '8px' },
  lg: { padding: '14px 24px', fontSize: '16px', radius: '7px', gap: '10px' },
};

function buildStyle(variant, size, hover, pressed, disabled) {
  const p = PALETTES[variant] || PALETTES.primary;
  const s = SIZES[size] || SIZES.md;

  if (disabled) {
    return {
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      gap: s.gap, padding: s.padding, fontSize: s.fontSize, borderRadius: s.radius,
      fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.12em',
      color: p.textDisabled, background: p.bgDisabled, border: `1px solid ${p.borderDisabled}`,
      cursor: 'not-allowed', boxShadow: 'none', transform: 'translateY(0)',
      transition: 'transform 0.08s ease, box-shadow 0.15s ease, filter 0.15s ease',
    };
  }

  const lipPx = pressed ? 1 : (hover ? 3 : 2);
  const lift = pressed ? 'translateY(1px)' : (hover ? 'translateY(-1px)' : 'translateY(0)');
  const glow = pressed
    ? `0 ${lipPx}px 0 ${p.lip}, 0 3px 8px ${p.glow}, inset 0 1px 0 rgba(255,255,255,0.25)`
    : `0 ${lipPx}px 0 ${p.lip}, 0 ${hover ? 10 : 6}px ${hover ? 20 : 14}px ${hover ? p.glowHover : p.glow}, inset 0 1px 0 rgba(255,255,255,${variant === 'ghost' ? 0 : 0.45})`;

  return {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    gap: s.gap, padding: s.padding, fontSize: s.fontSize, borderRadius: s.radius,
    fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.12em',
    color: p.text,
    background: hover ? p.bgHover : p.bgIdle,
    border: `1px solid ${p.border}`,
    cursor: 'pointer',
    boxShadow: variant === 'ghost' ? 'none' : glow,
    transform: lift,
    transition: 'transform 0.08s ease, box-shadow 0.15s ease, filter 0.15s ease, background 0.15s ease',
    filter: hover && !pressed ? 'brightness(1.04)' : 'none',
  };
}

export default function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  disabled = false,
  fullWidth = false,
  style,
  onClick,
  onMouseDown,
  onMouseUp,
  onMouseEnter,
  onMouseLeave,
  children,
  ...rest
}) {
  const [hover, setHover] = useState(false);
  const [pressed, setPressed] = useState(false);

  const baseStyle = buildStyle(variant, size, hover, pressed, disabled);
  const merged = { ...baseStyle, ...(fullWidth ? { width: '100%' } : {}), ...(style || {}) };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={(e) => { if (!disabled) setHover(true); onMouseEnter && onMouseEnter(e); }}
      onMouseLeave={(e) => { if (!disabled) { setHover(false); setPressed(false); } onMouseLeave && onMouseLeave(e); }}
      onMouseDown={(e) => { if (!disabled) setPressed(true); onMouseDown && onMouseDown(e); }}
      onMouseUp={(e) => { if (!disabled) setPressed(false); onMouseUp && onMouseUp(e); }}
      style={merged}
      {...rest}
    >
      {children}
    </button>
  );
}
