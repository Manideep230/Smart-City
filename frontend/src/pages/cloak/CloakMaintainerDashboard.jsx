import { useState, useEffect, useCallback } from 'react';
import { cloakAPI, podsAPI } from '../../services/api';
import { connectSocket } from '../../services/socket';
import Navbar from '../../components/Navbar';
import CloakDeposit from './CloakDeposit';
import CloakRetrieval from './CloakRetrieval';
import { toast } from 'react-toastify';

const STATUS_META = {
  available:            { color: '#16a34a', bg: '#dcfce7', icon: '🟢', label: 'Available' },
  reserved:             { color: '#d97706', bg: '#fef9c3', icon: '🟡', label: 'Reserved'  },
  occupied:             { color: '#2563eb', bg: '#dbeafe', icon: '🔵', label: 'Occupied'  },
  verification_pending: { color: '#7c3aed', bg: '#ede9fe', icon: '🟣', label: 'Verifying' },
  opening:              { color: '#0891b2', bg: '#cffafe', icon: '🔓', label: 'Opening'   },
  released:             { color: '#6b7280', bg: '#f3f4f6', icon: '⚪', label: 'Released'  },
  maintenance:          { color: '#dc2626', bg: '#fee2e2', icon: '🔴', label: 'Maintenance'},
};

export default function CloakMaintainerDashboard() {
  const [view, setView]         = useState('dashboard');  // dashboard | deposit | retrieval
  const [lockers, setLockers]   = useState([]);
  const [sessions, setSessions] = useState([]);
  const [stats, setStats]       = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [selectedLocker, setSelectedLocker] = useState(null);
  const [overrideModal, setOverrideModal]   = useState(false);
  const [overrideStatus, setOverrideStatus] = useState('available');
  const [apiService, setApiService]         = useState(cloakAPI);
  const [isPods, setIsPods]                 = useState(false);

  const load = useCallback(async () => {
    try {
      // First try cloakAPI
      const [lockersRes, sessionsRes, statsRes] = await Promise.all([
        cloakAPI.getLockers(),
        cloakAPI.listSessions(),
        cloakAPI.getStats(),
      ]);

      if (lockersRes.data && lockersRes.data.length > 0) {
        setLockers(lockersRes.data);
        setSessions(sessionsRes.data);
        setStats(statsRes.data.sessions);
        setActivity(statsRes.data.recent_activity || []);
        setApiService(cloakAPI);
        setIsPods(false);
      } else {
        // Try podsAPI
        const [podsRes, podSessionsRes, podStatsRes] = await Promise.all([
          podsAPI.getLockers(),
          podsAPI.listSessions(),
          podsAPI.getStats(),
        ]);
        setLockers(podsRes.data);
        setSessions(podSessionsRes.data);
        setStats(podStatsRes.data.sessions);
        setActivity(podStatsRes.data.recent_activity || []);
        setApiService(podsAPI);
        setIsPods(true);
      }
    } catch (err) {
      try {
        const [podsRes, podSessionsRes, podStatsRes] = await Promise.all([
          podsAPI.getLockers(),
          podsAPI.listSessions(),
          podsAPI.getStats(),
        ]);
        setLockers(podsRes.data);
        setSessions(podSessionsRes.data);
        setStats(podStatsRes.data.sessions);
        setActivity(podStatsRes.data.recent_activity || []);
        setApiService(podsAPI);
        setIsPods(true);
      } catch (err2) {
        toast.error('Failed to load storage data');
      }
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    load();
    const socket = connectSocket();
    socket.on('locker_update', (data) => {
      setLockers(prev => prev.map(l =>
        l.id === data.locker_id ? { ...l, status: data.status } : l
      ));
    });
    socket.on('pod_update', (data) => {
      setLockers(prev => prev.map(l =>
        l.id === data.pod_id ? { ...l, status: data.status } : l
      ));
    });
    socket.on('session_completed', () => load());
    return () => {
      socket.off('locker_update');
      socket.off('pod_update');
      socket.off('session_completed');
    };
  }, [load]);

  const handleOverride = async () => {
    try {
      await apiService.setLockerStatus(selectedLocker.id, { status: overrideStatus, reason: 'Maintainer override' });
      toast.success(`${isPods ? 'Pod' : 'Locker'} #${selectedLocker.locker_number} set to ${overrideStatus}`);
      setOverrideModal(false);
      load();
    } catch (err) { toast.error('Override failed'); }
  };

  const statCards = stats ? [
    { icon: isPods ? '📦' : '🗄️', label: `Total ${isPods ? 'Pods' : 'Lockers'}`, value: lockers.length, color: 'var(--accent)', bg: 'var(--accent-glow)' },
    { icon: '🟢', label: 'Available',           value: lockers.filter(l => l.status === 'available').length,  color: '#16a34a', bg: '#dcfce7' },
    { icon: '🔵', label: 'Occupied',            value: lockers.filter(l => l.status === 'occupied').length,   color: '#2563eb', bg: '#dbeafe' },
    { icon: '🔄', label: 'Retrieval Queue',     value: stats.retrieval_pending,    color: '#7c3aed', bg: '#ede9fe' },
    { icon: '✅', label: 'Completed Today',     value: stats.completed_today,      color: '#16a34a', bg: '#dcfce7' },
    { icon: '📥', label: 'Check-ins Today',     value: stats.check_ins_today,      color: 'var(--warning)', bg: 'var(--warning-glow)' },
  ] : [];

  if (view === 'deposit')   return <CloakDeposit onDone={() => { setView('dashboard'); load(); }} apiService={apiService} isPods={isPods} />;
  if (view === 'retrieval') return <CloakRetrieval sessions={sessions} onDone={() => { setView('dashboard'); load(); }} apiService={apiService} isPods={isPods} />;

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        {/* Page header */}
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h2>{isPods ? '📦 Pods Control Dashboard' : '🗄️ Locker Room Dashboard'}</h2>
            <p>{isPods ? 'Smart secure pod management with face recognition' : 'Smart locker management with face recognition'}</p>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-outline btn-sm" id="btn-refresh-cr" onClick={load}>↻ Refresh</button>
            <button className="btn btn-primary" id="btn-new-deposit" onClick={() => setView('deposit')}>
              📥 New Deposit
            </button>
            <button className="btn btn-success" id="btn-retrieval" onClick={() => setView('retrieval')}
              disabled={!sessions.some(s => s.status === 'active' || s.status === 'retrieval_pending')}>
              🔍 Retrieval
            </button>
          </div>
        </div>

        {loading ? (
          <div className="loading-screen"><div className="spinner" style={{ width: 48, height: 48, borderWidth: 4 }} /></div>
        ) : (
          <>
            {/* Stat cards */}
            <div className="stats-grid">
              {statCards.map(c => (
                <div key={c.label} className="stat-card">
                  <div className="stat-icon" style={{ background: c.bg, color: c.color }}>{c.icon}</div>
                  <div className="stat-value" style={{ color: c.color }}>{c.value}</div>
                  <div className="stat-label">{c.label}</div>
                </div>
              ))}
            </div>

            {/* Locker grid */}
            <div className="card" style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3>🗂️ {isPods ? 'Pod Grid' : 'Locker Grid'}</h3>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {Object.entries(STATUS_META).map(([k, m]) => (
                    <span key={k} style={{
                      background: m.bg, color: m.color,
                      padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600
                    }}>{m.icon} {m.label}</span>
                  ))}
                </div>
              </div>
              <div className="locker-grid">
                {lockers.map(l => {
                  const meta = STATUS_META[l.status] || STATUS_META.available;
                  return (
                    <div key={l.id} id={`locker-${l.locker_number}`}
                      className={`locker-cell locker-${l.status}`}
                      style={{ background: meta.bg, borderColor: meta.color }}
                      onClick={() => {
                        setSelectedLocker(l);
                        setOverrideStatus(l.status);
                        setOverrideModal(true);
                      }}
                      title={`${isPods ? 'Pod' : 'Locker'} #${l.locker_number} — ${meta.label}`}
                    >
                      <div className="locker-icon">{meta.icon}</div>
                      <div className="locker-num">#{l.locker_number}</div>
                      <div className="locker-status-label" style={{ color: meta.color }}>{meta.label}</div>
                      {l.status === 'opening' && <div className="locker-pulse-ring" />}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid-2">
              {/* Active sessions */}
              <div className="card">
                <h3 style={{ marginBottom: 14 }}>📋 Active Sessions</h3>
                <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {sessions.filter(s => ['active', 'retrieval_pending'].includes(s.status)).length === 0 ? (
                    <div className="empty-state" style={{ padding: '20px 0' }}>
                      <div className="empty-icon">📭</div><p>No active sessions</p>
                    </div>
                  ) : sessions.filter(s => ['active', 'retrieval_pending'].includes(s.status)).map(s => (
                    <div key={s.id} className="cloak-session-row">
                      <div className="cloak-session-locker" style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent)' }}>
                        #{s.locker_number}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{s.customer_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {s.mobile} | {s.item_description.slice(0, 28)}{s.item_description.length > 28 ? '…' : ''}
                        </div>
                      </div>
                      <span className={`badge cloak-badge-${s.status}`}>
                        {s.status === 'retrieval_pending' ? '🔄 Pending' : '✅ Active'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent activity */}
              <div className="card">
                <h3 style={{ marginBottom: 14 }}>📊 Recent Activity</h3>
                <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activity.length === 0 ? (
                    <div className="empty-state" style={{ padding: '20px 0' }}>
                      <div className="empty-icon">📡</div><p>No activity yet</p>
                    </div>
                  ) : activity.map((a, i) => (
                    <div key={i} className="cloak-activity-row">
                      <div className="cloak-activity-dot" />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{a.action.replace(/^(POD|CLOAK)_/g, '').replace(/_/g, ' ')}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {a.actor_name}
                          {a.locker_number ? ` · ${isPods ? 'Pod' : 'Locker'} #${a.locker_number}` : ''}
                        </div>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {new Date(a.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {/* Locker override modal */}
        {overrideModal && selectedLocker && (
          <div className="modal-overlay" onClick={() => setOverrideModal(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <h3>🔧 Override {isPods ? 'Pod' : 'Locker'} #{selectedLocker.locker_number}</h3>
              <p style={{ color: 'var(--text-secondary)', marginBottom: 18, fontSize: 14 }}>
                Current: <strong>{selectedLocker.status}</strong>
              </p>
              <div className="form-group">
                <label className="form-label">Set Status</label>
                <select className="form-select" value={overrideStatus}
                  onChange={e => setOverrideStatus(e.target.value)}>
                  {Object.entries(STATUS_META).map(([k, m]) => (
                    <option key={k} value={k}>{m.icon} {m.label}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
                <button className="btn btn-outline" onClick={() => setOverrideModal(false)}>Cancel</button>
                <button className="btn btn-primary" id="btn-override-confirm" onClick={handleOverride}>Apply Override</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
