import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import MyBidsPage from './pages/MyBidsPage';
import CreateAuctionPage from './pages/CreateAuctionPage';
import JoinAuctionPage from './pages/JoinAuctionPage';
import LiveAuctionsPage from './pages/LiveAuctionsPage';
import AuctionDetailPage from './pages/AuctionDetailPage';
import ListingsPage from './pages/ListingsPage';
import ProfilePage from './pages/ProfilePage';
import NotificationsPage from './pages/NotificationsPage';
import DashboardPage from './pages/DashboardPage';
import WatchlistPage from './pages/WatchlistPage';
import SupportPage from './pages/SupportPage';
import AdminPage from './pages/AdminPage';

function PublicRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to="/dashboard" replace /> : children;
}

export function PrivateRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
          <Route path="/register" element={<PublicRoute><RegisterPage /></PublicRoute>} />
          <Route path="/forgot-password" element={<PublicRoute><ForgotPasswordPage /></PublicRoute>} />
          <Route path="/join" element={<PrivateRoute><JoinAuctionPage /></PrivateRoute>} />

          {/* Authenticated */}
          <Route path="/auctions" element={<PrivateRoute><LiveAuctionsPage /></PrivateRoute>} />
          <Route path="/auctions/:auction_id" element={<PrivateRoute><AuctionDetailPage /></PrivateRoute>} />
          <Route path="/listings" element={<PrivateRoute><ListingsPage /></PrivateRoute>} />
          <Route path="/profile/me" element={<PrivateRoute><ProfilePage /></PrivateRoute>} />
          <Route path="/profile/:user_id" element={<PrivateRoute><ProfilePage /></PrivateRoute>} />
          <Route path="/notifications" element={<PrivateRoute><NotificationsPage /></PrivateRoute>} />
          <Route path="/dashboard" element={<PrivateRoute><DashboardPage /></PrivateRoute>} />
          <Route path="/watchlist" element={<PrivateRoute><WatchlistPage /></PrivateRoute>} />
          <Route path="/my-bids" element={<PrivateRoute><MyBidsPage /></PrivateRoute>} />
          <Route path="/create" element={<PrivateRoute><CreateAuctionPage /></PrivateRoute>} />
          <Route path="/support" element={<PrivateRoute><SupportPage /></PrivateRoute>} />
          <Route path="/admin/university" element={<PrivateRoute><AdminPage scope="university" /></PrivateRoute>} />
          <Route path="/admin/platform" element={<PrivateRoute><AdminPage scope="platform" /></PrivateRoute>} />

          {/* Catch-all — redirect to auctions or landing */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
