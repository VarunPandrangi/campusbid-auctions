import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

// Swallow noisy errors thrown by browser extensions (e.g. MetaMask's inpage.js)
// so the CRA dev-mode error overlay doesn't cover the app.
const isExtensionNoise = (source) => {
  if (!source) return false;
  const text = typeof source === 'string' ? source : (source.stack || source.message || '');
  return /chrome-extension:\/\/|moz-extension:\/\/|MetaMask|inpage\.js/i.test(text);
};

window.addEventListener('error', (event) => {
  if (isExtensionNoise(event.filename) || isExtensionNoise(event.error)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (isExtensionNoise(event.reason)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
});

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
