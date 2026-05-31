import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { criminalsAPI, sightingsAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { HiOutlineUsers, HiOutlineEye, HiOutlineUserAdd, HiOutlineCamera, HiOutlinePencil, HiOutlineClipboardList, HiOutlineCog } from 'react-icons/hi';

export default function OfficerDashboard() {
  const [stats, setStats] = useState({});
  const [sightingStats, setSightingStats] = useState({});
  const user = JSON.parse(localStorage.getItem('cw_user') || '{}');

  useEffect(() => {
    Promise.all([criminalsAPI.getStats(), sightingsAPI.getStats()])
      .then(([s, ss]) => { setStats(s.data); setSightingStats(ss.data); })
      .catch(console.error);
  }, []);

  const statCards = [
    { icon: <HiOutlineUsers />, value: stats.total || 0, label: 'Total Criminals', color: 'var(--accent)', bg: 'var(--accent-glow)' },
    { icon: <HiOutlineUserAdd />, value: stats.registered_by_me || 0, label: 'My Registrations', color: 'var(--purple)', bg: 'rgba(168,85,247,0.15)' },
    { icon: <HiOutlineEye />, value: sightingStats.today || 0, label: 'Sightings Today', color: 'var(--danger)', bg: 'var(--danger-glow)' },
    { icon: <HiOutlineEye />, value: sightingStats.this_week || 0, label: 'This Week', color: 'var(--warning)', bg: 'var(--warning-glow)' },
  ];

  const quickLinks = [
    { to: '/officer/register-criminal', icon: <HiOutlineUserAdd />, label: 'Register Criminal', desc: 'Add new criminal record with face data', color: 'var(--accent)' },
    { to: '/officer/update-status', icon: <HiOutlinePencil />, label: 'Update Status', desc: 'Change criminal status', color: 'var(--warning)' },
    { to: '/officer/criminals', icon: <HiOutlineClipboardList />, label: 'View Criminals', desc: 'Browse all criminal records', color: 'var(--purple)' },
    { to: '/officer/camera-monitor', icon: <HiOutlineCamera />, label: 'Camera Monitor', desc: 'Live surveillance with face detection', color: 'var(--danger)' },
    { to: '/officer/sightings', icon: <HiOutlineEye />, label: 'Sightings Log', desc: 'View all detection events', color: 'var(--success)' },
    { to: '/officer/cameras', icon: <HiOutlineCog />, label: 'Manage Cameras', desc: 'Add and configure cameras', color: 'var(--text-secondary)' },
  ];

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header">
          <h2>Welcome, {user.name || 'Officer'}</h2>
          <p>Officer Dashboard — Quick access to all surveillance tools</p>
        </div>
        <div className="stats-grid">
          {statCards.map((s, i) => (
            <div key={i} className="stat-card">
              <div className="stat-icon" style={{ background: s.bg, color: s.color }}>{s.icon}</div>
              <div className="stat-value" style={{ color: s.color }}>{s.value}</div>
              <div className="stat-label">{s.label}</div>
            </div>
          ))}
        </div>
        <h3 style={{ marginBottom: '16px' }}>Quick Actions</h3>
        <div className="grid-3">
          {quickLinks.map((link) => (
            <Link key={link.to} to={link.to} className="card" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div style={{ fontSize: '28px', color: link.color, flexShrink: 0 }}>{link.icon}</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: '15px', marginBottom: '4px' }}>{link.label}</div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{link.desc}</div>
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
