import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { authAPI, criminalsAPI, sightingsAPI, settingsAPI, adminAPI, cloakAPI } from '../services/api';
import { connectSocket } from '../services/socket';
import Navbar from '../components/Navbar';
import LiveMap from '../components/LiveMap';
import { HiOutlineUsers, HiOutlineBell, HiOutlineShieldCheck, HiOutlineUserAdd } from 'react-icons/hi';
import { toast } from 'react-toastify';

export default function AdminDashboard() {
  const [stats, setStats] = useState({ total: 0, escaped: 0, released: 0 });
  const [sightingStats, setSightingStats] = useState({ total: 0, today: 0 });
  const [users, setUsers] = useState([]);
  const [sightings, setSightings] = useState([]);
  const [settings, setSettings] = useState({ alert_radius_km: 5.0 });
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUser, setNewUser] = useState({ name: '', email: '', password: '', phone: '', role: 'policeman' });
  const [loading, setLoading] = useState(true);
  const [cloakStats, setCloakStats] = useState({ maintainers: 0, available: 0, occupied: 0, active_sessions: 0 });
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
    const socket = connectSocket();
    socket.on('new_sighting', (data) => {
      // Prepend live alerts to the sightings list immediately
      setSightings(prev => [{
        id: data.sighting_id,
        criminal_name: data.criminal_name,
        criminal_crimes: data.criminal_crimes,
        criminal_status: data.criminal_status,
        criminal_photo: data.criminal_photo,
        location: data.location,
        timestamp: data.timestamp,
        snapshot_image: data.snapshot,
        camera_name: '',
        isLive: true
      }, ...prev].slice(0, 100));
      setSightingStats(prev => ({ ...prev, today: prev.today + 1, total: prev.total + 1 }));
      toast.error(`🚨 ${data.criminal_name} spotted at ${data.location}!`, { autoClose: 10000 });
    });
    return () => socket.off('new_sighting');
  }, []);

  const loadData = async () => {
    try {
      const res = await adminAPI.getDashboardData();
      const { criminal_stats, sighting_stats, users, sightings, settings } = res.data;
      
      setStats(criminal_stats);
      setSightingStats(sighting_stats);
      setUsers(users);
      setSightings(sightings);
      setSettings(settings);

      // Load cloak room summary (non-blocking)
      cloakAPI.getStats().then(cr => {
        const ls = cr.data?.lockers || {};
        const ss = cr.data?.sessions || {};
        const allLockers = Object.values(ls).reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0);
        setCloakStats({
          maintainers: users.filter(u => u.role === 'cloak_maintainer').length,
          available:   ls.available   || 0,
          occupied:    ls.occupied    || 0,
          active_sessions: ss.active  || 0,
        });
      }).catch(() => {});
    } catch (err) { 
      console.error(err); 
      toast.error('Failed to load dashboard data');
    } finally { 
      setLoading(false); 
    }
  };

  const updateRadius = async (val) => {
    try {
      const newRadius = parseFloat(val);
      await settingsAPI.update({ alert_radius_km: newRadius });
      setSettings(prev => ({ ...prev, alert_radius_km: newRadius }));
      toast.success(`Alert radius updated to ${newRadius} km`);
    } catch (err) { toast.error('Failed to update radius'); }
  };

  const handleAddUser = async (e) => {
    e.preventDefault();
    try {
      await authAPI.register(newUser);
      toast.success('Policeman added successfully');
      setShowAddUser(false);
      setNewUser({ name: '', email: '', password: '', phone: '', role: 'policeman' });
      loadData();
    } catch (err) { toast.error(err.response?.data?.error || 'Failed to add user'); }
  };

  const toggleUser = async (id, isActive) => {
    try {
      await authAPI.updateUser(id, { is_active: !isActive });
      toast.success(isActive ? 'User deactivated' : 'User activated');
      loadData();
    } catch (err) { toast.error('Failed to update user'); }
  };

  const statCards = [
    { icon: <HiOutlineUsers />, value: stats.total, label: 'Total Criminals', color: 'var(--accent)', bg: 'var(--accent-glow)' },
    { icon: <HiOutlineBell />, value: sightingStats.today, label: 'Sightings Today', color: 'var(--danger)', bg: 'var(--danger-glow)' },
    { icon: <HiOutlineShieldCheck />, value: users.filter(u => u.role === 'policeman').length, label: 'Policemen', color: 'var(--success)', bg: 'var(--success-glow)' },
    { icon: <HiOutlineBell />, value: stats.escaped || 0, label: 'Escaped', color: 'var(--warning)', bg: 'var(--warning-glow)' },
    { icon: '🗄️', value: cloakStats.maintainers, label: 'Cloak Maintainers', color: '#7c3aed', bg: 'rgba(124,58,237,0.1)' },
    { icon: '🔵', value: cloakStats.occupied, label: 'Occupied Lockers', color: '#2563eb', bg: '#dbeafe' },
  ];

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header">
          <h2>Admin Dashboard</h2>
          <p>Real-time surveillance monitoring & management</p>
        </div>

        <div className="stats-grid">
          {statCards.map((s) => (
            <div key={s.label} className="stat-card">
              <div className="stat-icon" style={{ background: s.bg, color: s.color }}>{s.icon}</div>
              <div className="stat-value" style={{ color: s.color }}>{s.value}</div>
              <div className="stat-label">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Live Operational Map */}
        <div className="card" style={{ marginBottom: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3>🗺️ Live Operational Map</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--bg-input)', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Alert Radius:</span>
              <input 
                type="number" 
                value={settings.alert_radius_km} 
                onChange={(e) => setSettings({ ...settings, alert_radius_km: e.target.value })}
                onBlur={(e) => updateRadius(e.target.value)}
                style={{ width: '60px', background: 'transparent', border: 'none', color: 'var(--text-primary)', fontWeight: 'bold', outline: 'none' }}
              />
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>km</span>
            </div>
          </div>
          <LiveMap />
        </div>

        {/* Full-width Sighting History */}
        <div className="card" style={{ marginBottom: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3>🚨 Sighting History ({sightings.length})</h3>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span className="badge badge-escaped" style={{ fontSize: '11px' }}>Live via Socket.IO</span>
              <button className="btn btn-outline btn-sm" onClick={loadData}>↻ Refresh</button>
            </div>
          </div>

          {sightings.length === 0 ? (
            <div className="empty-state" style={{ padding: '40px 0' }}>
              <div className="empty-icon">📡</div>
              <p>No sightings recorded yet</p>
              <p style={{ fontSize: '12px', marginTop: '4px' }}>Sightings appear when a criminal is detected on camera</p>
            </div>
          ) : (
            <div style={{ maxHeight: '500px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {sightings.map((a, i) => (
                <div key={a.id || i} className="alert-card" style={{ borderLeftColor: a.isLive ? 'var(--danger)' : 'var(--accent)', animation: a.isLive ? 'pulse 1s ease' : 'none' }}>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', width: '100%' }}>
                    {/* Criminal photo */}
                    <img 
                      src={`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/criminals/${a.criminal_id}/image`} 
                      alt="" 
                      className="alert-photo" 
                      onError={(e) => { e.target.src = 'https://via.placeholder.com/60?text=👤'; }}
                    />
                    {/* Info */}
                    <div className="alert-info" style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div className="alert-name">{a.criminal_name || 'Unknown'}</div>
                          <div className="alert-detail">Crimes: {(a.criminal_crimes || []).join(', ') || '—'}</div>
                          <div className="alert-detail">Status: <span className={`badge badge-${a.criminal_status}`}>{a.criminal_status}</span></div>
                          <div className="alert-detail">📍 {a.location || a.camera_location || '—'}</div>
                          {a.camera_name && <div className="alert-detail">📹 {a.camera_name}</div>}
                        </div>
                        {/* Snapshot thumbnail */}
                        <img
                          src={`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/sightings/${a.id}/image`}
                          alt="snapshot"
                          style={{ width: '80px', height: '60px', borderRadius: '6px', objectFit: 'cover', border: '1px solid var(--border)' }}
                          onError={(e) => { e.target.style.display = 'none'; }}
                        />
                      </div>
                      <div className="alert-time">{new Date(a.timestamp).toLocaleString()}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid-2">
          {/* Manage Policemen */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3>👮 Manage Policemen</h3>
              <button className="btn btn-primary btn-sm" onClick={() => setShowAddUser(true)}><HiOutlineUserAdd /> Add</button>
            </div>
            <div className="table-container">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {users.filter(u => u.role === 'policeman').map(u => (
                    <tr key={u.id || u._id}>
                      <td style={{ fontWeight: 600 }}>{u.name}</td>
                      <td style={{ color: 'var(--text-secondary)' }}>{u.email}</td>
                      <td><span className={`badge ${u.is_active ? 'badge-active' : 'badge-inactive'}`}>{u.is_active ? 'Active' : 'Inactive'}</span></td>
                      <td><button className={`btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-success'}`} onClick={() => toggleUser(u.id, u.is_active)}>{u.is_active ? 'Deactivate' : 'Activate'}</button></td>
                    </tr>
                  ))}
                  {users.filter(u => u.role === 'policeman').length === 0 && <tr key="no-policemen"><td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '30px' }}>No policemen added yet</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {/* Stats Summary */}
          <div className="card">
            <h3 style={{ marginBottom: '16px' }}>📊 Statistics</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[
                { label: 'Total Criminals Registered', value: stats.total },
                { label: 'Total Sightings (All Time)', value: sightingStats.total },
                { label: 'Sightings Today', value: sightingStats.today },
                { label: 'This Week', value: sightingStats.this_week || 0 },
                { label: 'In Jail', value: stats.in_jail || 0 },
                { label: 'Released', value: stats.released || 0 },
                { label: 'Out on Bail', value: stats.bail || 0 },
                { label: 'Escaped', value: stats.escaped || 0 },
              ].map((row, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>{row.label}</span>
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{row.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Cloak Room Quick Access */}
        <div className="card" style={{ marginBottom: 24, background: 'linear-gradient(135deg, rgba(37,99,235,0.04), rgba(124,58,237,0.04))', border: '1px solid rgba(37,99,235,0.15)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 28 }}>🗄️</span>
              <div>
                <h3 style={{ margin: 0 }}>Smart Cloak Room</h3>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>Face-recognition locker management</p>
              </div>
            </div>
            <button className="btn btn-primary" id="btn-goto-cloak" onClick={() => navigate('/admin/cloak-room')}>
              Manage Cloak Room →
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
            {[
              { icon: '👤', label: 'Maintainers',      value: cloakStats.maintainers,   color: '#7c3aed' },
              { icon: '🟢', label: 'Available Lockers', value: cloakStats.available,      color: '#16a34a' },
              { icon: '🔵', label: 'Occupied Lockers',  value: cloakStats.occupied,       color: '#2563eb' },
              { icon: '📋', label: 'Active Sessions',   value: cloakStats.active_sessions, color: '#d97706' },
            ].map(c => (
              <div key={c.label} style={{
                background: '#fff', border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)', padding: '14px 16px',
                textAlign: 'center',
              }}>
                <div style={{ fontSize: 22, marginBottom: 4 }}>{c.icon}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: c.color }}>{c.value}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{c.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Add New Policeman Modal */}
        {showAddUser && (
          <div className="modal-overlay" onClick={() => setShowAddUser(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <h3>Add New Policeman</h3>
              <form onSubmit={handleAddUser}>
                <div className="form-group"><label className="form-label">Full Name</label><input className="form-input" value={newUser.name} onChange={e => setNewUser({...newUser, name: e.target.value})} required /></div>
                <div className="form-group"><label className="form-label">Email</label><input className="form-input" type="email" value={newUser.email} onChange={e => setNewUser({...newUser, email: e.target.value})} required /></div>
                <div className="form-group"><label className="form-label">Password</label><input className="form-input" type="password" value={newUser.password} onChange={e => setNewUser({...newUser, password: e.target.value})} required /></div>
                <div className="form-group"><label className="form-label">Phone</label><input className="form-input" value={newUser.phone} onChange={e => setNewUser({...newUser, phone: e.target.value})} /></div>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-outline" onClick={() => setShowAddUser(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary">Add Policeman</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
