import { useState, useEffect, useCallback, useRef } from 'react';
import { cloakAPI, authAPI } from '../../services/api';
import Navbar from '../../components/Navbar';
import DeviceProvisioningPanel from '../../components/DeviceProvisioningPanel';
import { toast } from 'react-toastify';

export default function CloakAdminPanel() {
  const [tab, setTab]             = useState('overview');  // overview | maintainers | sessions | devices | audit
  const [maintainers, setMaintainers] = useState([]);
  const [allSessions, setAllSessions] = useState([]);
  const [auditLog, setAuditLog]   = useState([]);
  const [allLockers, setAllLockers] = useState([]);
  const [stats, setStats]         = useState(null);
  const [loading, setLoading]     = useState(true);
  const [showAdd, setShowAdd]     = useState(false);
  // Individual state fields — avoids .map() re-render stealing focus
  const [mName,    setMName]    = useState('');
  const [mEmail,   setMEmail]   = useState('');
  const [mPass,    setMPass]    = useState('');
  const [mPhone,   setMPhone]   = useState('');
  const [mLockers, setMLockers] = useState(10);
  const overlayRef  = useRef(null);
  // Delete confirmation modal state
  const [deleteConfirm, setDeleteConfirm] = useState(null); // { id, name } | null
  // Refs for Tab-on-Enter navigation inside the form
  const refEmail    = useRef(null);
  const refPass     = useRef(null);
  const refPhone    = useRef(null);
  const refLockers  = useRef(null);
  const refSubmit   = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, sRes, lRes, stRes] = await Promise.all([
        cloakAPI.getMaintainers(),
        cloakAPI.listSessions(),
        cloakAPI.getLockers(),
        cloakAPI.getStats(),
      ]);
      setMaintainers(mRes.data);
      setAllSessions(sRes.data);
      setAllLockers(lRes.data);
      setStats(stRes.data);
    } catch (err) {
      toast.error('Failed to load admin data');
    } finally { setLoading(false); }
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const res = await cloakAPI.getAuditLog({ limit: 100 });
      setAuditLog(res.data);
    } catch (err) { toast.error('Failed to load audit log'); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (tab === 'audit') loadAudit(); }, [tab, loadAudit]);

  const resetMaintainerForm = () => {
    setMName(''); setMEmail(''); setMPass(''); setMPhone(''); setMLockers(10);
  };

  const handleAddMaintainer = async (e) => {
    e.preventDefault();
    try {
      await cloakAPI.createMaintainer({
        name: mName, email: mEmail, password: mPass,
        phone: mPhone, locker_count: parseInt(mLockers)
      });
      toast.success(`Maintainer ${mName} created with ${mLockers} lockers`);
      setShowAdd(false);
      resetMaintainerForm();
      load();
    } catch (err) { toast.error(err.response?.data?.error || 'Failed to create maintainer'); }
  };

  // Only close modal when user clicks the dark backdrop itself, not content inside it
  const handleOverlayMouseDown = (e) => {
    if (e.target === overlayRef.current) {
      setShowAdd(false);
      resetMaintainerForm();
    }
  };

  const handleDeleteMaintainer = (id, name) => {
    // Show custom in-screen confirmation instead of window.confirm
    setDeleteConfirm({ id, name });
  };

  const confirmDelete = async () => {
    const { id, name } = deleteConfirm;
    setDeleteConfirm(null);
    try {
      const res = await cloakAPI.deleteMaintainer(id);
      toast.success(res.data.message);
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Delete failed');
    }
  };

  const toggleMaintainer = async (id, isActive) => {
    try {
      await cloakAPI.updateMaintainer(id, { is_active: !isActive });
      toast.success(isActive ? 'Maintainer deactivated' : 'Maintainer activated');
      load();
    } catch (err) { toast.error('Update failed'); }
  };

  const handleCancelSession = async (id) => {
    if (!window.confirm('Force-cancel this session?')) return;
    try {
      await cloakAPI.cancelSession(id, { reason: 'Admin force-cancel' });
      toast.success('Session cancelled');
      load();
    } catch (err) { toast.error('Cancel failed'); }
  };

  const TABS = [
    { id: 'overview',    icon: '📊', label: 'Overview' },
    { id: 'maintainers', icon: '👤', label: 'Maintainers' },
    { id: 'sessions',    icon: '📋', label: 'All Sessions' },
    { id: 'devices',     icon: 'QR', label: 'Devices' },
    { id: 'audit',       icon: '🔍', label: 'Audit Log' },
  ];

  const ACTION_ICONS = {
    SESSION_CREATED: '📥', FACE_ENROLLED: '🪪', FACE_VERIFIED: '✅', FACE_MISMATCH: '❌',
    LOCKER_OPENED: '🔓', SESSION_COMPLETED: '🎉', SESSION_CANCELLED: '🚫',
    MAINTAINER_CREATED: '👤', MAINTAINER_DELETED: '🗑️', LOCKER_STATUS_OVERRIDE: '🔧',
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header">
          <h2>🗄️ Locker Room — Admin Control</h2>
          <p>Manage maintainers, monitor all lockers, and inspect full audit trail</p>
        </div>

        {/* Tabs — type="button" prevents accidental form submission */}
        <div className="cloak-tabs">
          {TABS.map(t => (
            <button key={t.id} id={`tab-${t.id}`} type="button"
              className={`cloak-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="loading-screen"><div className="spinner" style={{ width: 48, height: 48, borderWidth: 4 }} /></div>
        ) : (
          <>
            {/* ── OVERVIEW ── */}
            {tab === 'overview' && stats && (
              <>
                <div className="stats-grid" style={{ marginTop: 20 }}>
                  {[
                    { icon: '👤', label: 'Maintainers',    value: maintainers.length,                                 color: 'var(--accent)', bg: 'var(--accent-glow)' },
                    { icon: '🗄️', label: 'Total Lockers',  value: allLockers.length,                                  color: '#2563eb', bg: '#dbeafe' },
                    { icon: '🟢', label: 'Available',       value: allLockers.filter(l => l.status === 'available').length, color: '#16a34a', bg: '#dcfce7' },
                    { icon: '🔵', label: 'Occupied',        value: allLockers.filter(l => l.status === 'occupied').length,  color: '#2563eb', bg: '#dbeafe' },
                    { icon: '✅', label: 'Completed Today', value: stats.sessions?.completed_today || 0,               color: '#16a34a', bg: '#dcfce7' },
                    { icon: '📋', label: 'Total Sessions',  value: stats.sessions?.total || 0,                         color: 'var(--warning)', bg: 'var(--warning-glow)' },
                  ].map(c => (
                    <div key={c.label} className="stat-card">
                      <div className="stat-icon" style={{ background: c.bg, color: c.color }}>{c.icon}</div>
                      <div className="stat-value" style={{ color: c.color }}>{c.value}</div>
                      <div className="stat-label">{c.label}</div>
                    </div>
                  ))}
                </div>
                {/* Locker overview per maintainer */}
                <div className="card" style={{ marginTop: 8 }}>
                  <h3 style={{ marginBottom: 16 }}>📊 Locker Occupancy by Maintainer</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {maintainers.map(m => {
                      const mLockers = allLockers.filter(l => l.maintainer_id === m.id);
                      const occupied = mLockers.filter(l => l.status !== 'available' && l.status !== 'maintenance').length;
                      const pct      = mLockers.length ? Math.round((occupied / mLockers.length) * 100) : 0;
                      return (
                        <div key={m.id}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                            <span style={{ fontWeight: 600, fontSize: 14 }}>{m.name}</span>
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{occupied}/{mLockers.length} ({pct}%)</span>
                          </div>
                          <div style={{ height: 8, background: 'var(--bg-input)', borderRadius: 8, overflow: 'hidden' }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: pct > 80 ? 'var(--danger)' : pct > 50 ? 'var(--warning)' : 'var(--success)', borderRadius: 8, transition: 'width 0.6s' }} />
                          </div>
                        </div>
                      );
                    })}
                    {maintainers.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>No maintainers yet</p>}
                  </div>
                </div>
              </>
            )}

            {/* ── MAINTAINERS ── */}
            {tab === 'maintainers' && (
              <div className="card" style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3>👤 Cloak Room Maintainers</h3>
                  <button className="btn btn-primary btn-sm" id="btn-add-maintainer" onClick={() => setShowAdd(true)}>+ Add Maintainer</button>
                </div>
                <div className="table-container">
                  <table className="data-table">
                    <thead><tr>
                      <th>Name</th><th>Email</th><th>Phone</th><th>Lockers</th><th>Status</th><th>Actions</th>
                    </tr></thead>
                    <tbody>
                      {maintainers.map(m => {
                        const mLockers = allLockers.filter(l => l.maintainer_id === m.id);
                        return (
                          <tr key={m.id}>
                            <td style={{ fontWeight: 600 }}>{m.name}</td>
                            <td style={{ color: 'var(--text-secondary)' }}>{m.email}</td>
                            <td>{m.phone || '—'}</td>
                            <td><span style={{ fontWeight: 700, color: 'var(--accent)' }}>{mLockers.length}</span></td>
                            <td><span className={`badge ${m.is_active ? 'badge-active' : 'badge-inactive'}`}>{m.is_active ? 'Active' : 'Inactive'}</span></td>
                            <td>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                <button
                                  className={`btn btn-sm ${m.is_active ? 'btn-warning' : 'btn-success'}`}
                                  onClick={() => toggleMaintainer(m.id, m.is_active)}>
                                  {m.is_active ? 'Deactivate' : 'Activate'}
                                </button>
                                <button
                                  className="btn btn-sm btn-danger"
                                  id={`btn-delete-m-${m.id}`}
                                  onClick={() => handleDeleteMaintainer(m.id, m.name)}
                                  title="Permanently delete this maintainer">
                                  🗑️ Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {maintainers.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>No maintainers created yet</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── ALL SESSIONS ── */}
            {tab === 'sessions' && (
              <div className="card" style={{ marginTop: 20 }}>
                <h3 style={{ marginBottom: 16 }}>📋 All Sessions</h3>
                <div className="table-container">
                  <table className="data-table">
                    <thead><tr>
                      <th>Session ID</th><th>Customer</th><th>Mobile</th><th>Locker</th>
                      <th>Status</th><th>Check In</th><th>Check Out</th><th>Action</th>
                    </tr></thead>
                    <tbody>
                      {allSessions.map(s => (
                        <tr key={s.id}>
                          <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{s.session_id}</td>
                          <td style={{ fontWeight: 600 }}>{s.customer_name}</td>
                          <td>{s.mobile}</td>
                          <td style={{ fontWeight: 700, color: 'var(--accent)' }}>#{s.locker_number}</td>
                          <td><span className={`badge cloak-badge-${s.status}`}>{s.status}</span></td>
                          <td style={{ fontSize: 12 }}>{new Date(s.check_in_at).toLocaleString()}</td>
                          <td style={{ fontSize: 12 }}>{s.check_out_at ? new Date(s.check_out_at).toLocaleString() : '—'}</td>
                          <td>
                            {['active', 'retrieval_pending'].includes(s.status) && (
                              <button className="btn btn-danger btn-sm"
                                onClick={() => handleCancelSession(s.id)}>Cancel</button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {allSessions.length === 0 && <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>No sessions yet</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* DEVICE PROVISIONING */}
            {tab === 'devices' && (
              <DeviceProvisioningPanel
                apiService={cloakAPI}
                title="Locker IoT Devices"
                itemLabel="locker"
              />
            )}

            {/* ── AUDIT LOG ── */}
            {tab === 'audit' && (
              <div className="card" style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3>🔍 Audit Log</h3>
                  <button className="btn btn-outline btn-sm" onClick={loadAudit}>↻ Refresh</button>
                </div>
                <div style={{ maxHeight: 600, overflowY: 'auto' }}>
                  <div className="timeline">
                    {auditLog.map((e, i) => (
                      <div key={i} className="timeline-item">
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <div>
                            <span style={{ fontSize: 18, marginRight: 8 }}>{ACTION_ICONS[e.action] || '📌'}</span>
                            <span className="timeline-status">{e.action.replace(/_/g, ' ')}</span>
                          </div>
                          <span className="timeline-date">{new Date(e.timestamp).toLocaleString()}</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                          Actor: <strong>{e.actor_name}</strong>
                          {e.locker_number && <> · Locker <strong>#{e.locker_number}</strong></>}
                          {e.session_id && <> · Session <code style={{ fontSize: 11 }}>{e.session_id.slice(-8)}</code></>}
                          {e.details && Object.keys(e.details).length > 0 && (
                            <span style={{ marginLeft: 8, color: 'var(--text-muted)' }}>
                              {Object.entries(e.details).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                    {auditLog.length === 0 && <div className="empty-state"><div className="empty-icon">📡</div><p>No audit entries yet</p></div>}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Add Maintainer Modal
             - overlayRef + onMouseDown: only closes when clicking the dark backdrop,
               never when interacting with the form itself.
             - Individual state fields (not .map): prevents React re-mounting inputs
               on every keystroke which was stealing focus.                          */}
        {showAdd && (
          <div
            ref={overlayRef}
            className="modal-overlay"
            onMouseDown={handleOverlayMouseDown}
          >
            <div className="modal cloak-modal" onMouseDown={e => e.stopPropagation()}>
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                <h3 style={{ margin: 0 }}>🗄️ Add Locker Room Maintainer</h3>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text-muted)', lineHeight: 1 }}
                  onClick={() => { setShowAdd(false); resetMaintainerForm(); }}
                  title="Close"
                >✕</button>
              </div>

              <form onSubmit={handleAddMaintainer} autoComplete="off">
                {/* Full Name */}
                <div className="form-group">
                  <label htmlFor="add-m-name" className="form-label">Full Name *</label>
                  <input
                    id="add-m-name"
                    className="form-input"
                    type="text"
                    placeholder="e.g. Ramesh Kumar"
                    required
                    autoComplete="off"
                    value={mName}
                    onChange={e => setMName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); refEmail.current?.focus(); } }}
                  />
                </div>

                {/* Email */}
                <div className="form-group">
                  <label htmlFor="add-m-email" className="form-label">Email Address *</label>
                  <input
                    id="add-m-email"
                    ref={refEmail}
                    className="form-input"
                    type="email"
                    placeholder="maintainer@example.com"
                    required
                    autoComplete="new-email"
                    value={mEmail}
                    onChange={e => setMEmail(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); refPass.current?.focus(); } }}
                  />
                </div>

                {/* Password */}
                <div className="form-group">
                  <label htmlFor="add-m-pass" className="form-label">Password *</label>
                  <input
                    id="add-m-pass"
                    ref={refPass}
                    className="form-input"
                    type="password"
                    placeholder="Min. 6 characters"
                    required
                    autoComplete="new-password"
                    value={mPass}
                    onChange={e => setMPass(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); refPhone.current?.focus(); } }}
                  />
                </div>

                {/* Phone */}
                <div className="form-group">
                  <label htmlFor="add-m-phone" className="form-label">Phone Number</label>
                  <input
                    id="add-m-phone"
                    ref={refPhone}
                    className="form-input"
                    type="tel"
                    placeholder="Optional"
                    autoComplete="off"
                    value={mPhone}
                    onChange={e => setMPhone(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); refLockers.current?.focus(); } }}
                  />
                </div>

                {/* Locker count */}
                <div className="form-group">
                  <label htmlFor="add-m-lockers" className="form-label">Number of Lockers *</label>
                  <input
                    id="add-m-lockers"
                    ref={refLockers}
                    className="form-input"
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={mLockers}
                    onChange={e => setMLockers(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); refSubmit.current?.focus(); } }}
                  />
                  <small style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                    Lockers will be automatically provisioned (1–200)
                  </small>
                </div>

                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => { setShowAdd(false); resetMaintainerForm(); }}
                  >Cancel</button>
                  <button
                    ref={refSubmit}
                    type="submit"
                    className="btn btn-primary"
                    id="btn-create-maintainer"
                  >✓ Create Maintainer</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Delete Confirmation Modal ── */}
        {deleteConfirm && (
          <div className="modal-overlay" style={{ zIndex: 1100 }}>
            <div className="modal" style={{ maxWidth: 420, textAlign: 'center' }}>
              {/* Danger icon */}
              <div style={{
                width: 64, height: 64, borderRadius: '50%',
                background: 'var(--danger-glow)', display: 'flex',
                alignItems: 'center', justifyContent: 'center',
                fontSize: 32, margin: '0 auto 16px'
              }}>🗑️</div>

              <h3 style={{ marginBottom: 8, color: 'var(--text-primary)' }}>Delete Maintainer</h3>

              <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginBottom: 8 }}>
                You are about to permanently delete:
              </p>
              <div style={{
                background: 'var(--danger-glow)',
                border: '1px solid rgba(220,38,38,0.2)',
                borderRadius: 'var(--radius-md)',
                padding: '10px 16px',
                marginBottom: 16,
                fontWeight: 700,
                fontSize: 16,
                color: 'var(--danger)'
              }}>
                {deleteConfirm.name}
              </div>

              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 24, lineHeight: 1.6 }}>
                ⚠️ This will delete their account, all lockers, and historical session data.
                <br />
                <strong style={{ color: 'var(--danger)' }}>This action cannot be undone.</strong>
              </p>

              <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ minWidth: 110 }}
                  id="btn-delete-cancel"
                  onClick={() => setDeleteConfirm(null)}
                >
                  ✕ Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  style={{ minWidth: 110 }}
                  id="btn-delete-confirm"
                  onClick={confirmDelete}
                >
                  🗑️ Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
