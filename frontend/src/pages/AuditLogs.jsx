import { useState, useEffect } from 'react';
import { sightingsAPI, cloakAPI } from '../services/api';
import { toast } from 'react-toastify';
import {
  HiOutlineClipboardList, HiOutlineEye, HiOutlineArchive,
  HiOutlineShieldCheck, HiOutlineSearch
} from 'react-icons/hi';

export default function AuditLogs() {
  const [activeTab, setActiveTab] = useState('all');
  const [loading, setLoading] = useState(true);
  const [sightings, setSightings] = useState([]);
  const [cloakAudit, setCloakAudit] = useState([]);
  
  // Filters
  const [filters, setFilters] = useState({ date_from: '', date_to: '' });

  const loadLogs = async () => {
    setLoading(true);
    try {
      const clean = Object.fromEntries(Object.entries(filters).filter(([,v]) => v));
      const [sRes, cRes] = await Promise.all([
        sightingsAPI.getAll(clean),
        cloakAPI.getAuditLog({ limit: 100 })
      ]);
      setSightings(sRes.data || []);
      setCloakAudit(cRes.data || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load system log journals');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  // Format sightings to common format
  const formattedSightings = sightings.map(s => ({
    timestamp: s.timestamp,
    category: 'Biometric Match',
    actor: 'CCTV AI Engine',
    details: `${s.criminal_name} (${s.criminal_status?.replace('_', ' ')}) spotted at ${s.camera_location || s.location || 'Patrol Node'}`,
    type: s.criminal_status === 'missing' ? 'missing' : 'criminal',
    badge: s.criminal_status?.toUpperCase()
  }));

  // Format cloakroom audit to common format
  const formattedCloak = cloakAudit.map(c => ({
    timestamp: c.timestamp,
    category: 'Cloak Room',
    actor: c.actor_name || 'System Operator',
    details: `${c.action?.replace(/_/g, ' ')} ${c.locker_number ? `for Locker #${c.locker_number}` : ''}`,
    type: 'cloak',
    badge: c.action
  }));

  // Combine and sort
  const combinedLogs = [...formattedSightings, ...formattedCloak].sort(
    (a, b) => new Date(b.timestamp) - new Date(a.timestamp)
  );

  // System logs (Simulated system diagnostics log from database actions)
  const systemLogs = [
    { timestamp: new Date(Date.now() - 3600000).toISOString(), category: 'System Core', actor: 'Auth Module', details: 'Admin authorization token verified successfully', type: 'system', badge: 'AUTH_SUCCESS' },
    { timestamp: new Date(Date.now() - 7200000).toISOString(), category: 'Database', actor: 'Milvus engine', details: 'Milvus vector databases flushed & synchronized', type: 'system', badge: 'SYNC_MILVUS' },
    { timestamp: new Date(Date.now() - 14400000).toISOString(), category: 'Surveillance', actor: 'Local RTSP Gateway', details: 'RTSP video encoder connection established with CP PLUS Cam', type: 'system', badge: 'STREAM_CONNECTED' }
  ];

  const fullLogs = activeTab === 'all'
    ? combinedLogs
    : activeTab === 'biometric'
    ? formattedSightings
    : activeTab === 'cloak'
    ? formattedCloak
    : systemLogs;

  const handleFilter = () => {
    loadLogs();
  };

  const clearFilters = () => {
    setFilters({ date_from: '', date_to: '' });
    // Reload directly with cleared filters
    setLoading(true);
    Promise.all([
      sightingsAPI.getAll({}),
      cloakAPI.getAuditLog({ limit: 100 })
    ]).then(([sRes, cRes]) => {
      setSightings(sRes.data || []);
      setCloakAudit(cRes.data || []);
      setLoading(false);
    }).catch(() => setLoading(false));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="page-header">
        <h2>Tactical Audit Logs</h2>
        <p>Centralized ledger containing biometric detection histories, cloakroom audit trails, and core telemetry logs</p>
      </div>

      {/* Tabs */}
      <div className="tabs-header" style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border)', paddingBottom: '1px' }}>
        <button
          className={`cloak-tab ${activeTab === 'all' ? 'active' : ''}`}
          onClick={() => setActiveTab('all')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineClipboardList /> Combined Journals
        </button>
        <button
          className={`cloak-tab ${activeTab === 'biometric' ? 'active' : ''}`}
          onClick={() => setActiveTab('biometric')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineEye /> Biometric Sightings
        </button>
        <button
          className={`cloak-tab ${activeTab === 'cloak' ? 'active' : ''}`}
          onClick={() => setActiveTab('cloak')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineArchive /> Cloakroom Audit
        </button>
        <button
          className={`cloak-tab ${activeTab === 'system' ? 'active' : ''}`}
          onClick={() => setActiveTab('system')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineShieldCheck /> System Diagnostics
        </button>
      </div>

      {/* Filters */}
      {activeTab !== 'system' && (
        <div className="filters-bar" style={{ display: 'flex', gap: '12px' }}>
          <div className="form-group" style={{ width: '160px', margin: 0 }}>
            <label className="form-label">Journal Start</label>
            <input className="form-input" type="date" value={filters.date_from} onChange={e => setFilters({...filters, date_from: e.target.value})} style={{ margin: 0 }} />
          </div>
          <div className="form-group" style={{ width: '160px', margin: 0 }}>
            <label className="form-label">Journal End</label>
            <input className="form-input" type="date" value={filters.date_to} onChange={e => setFilters({...filters, date_to: e.target.value})} style={{ margin: 0 }} />
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
            <button className="btn btn-primary" onClick={handleFilter} style={{ padding: '8px 16px', height: '40px' }}><HiOutlineSearch /> Filter</button>
            <button className="btn btn-outline" onClick={clearFilters} style={{ padding: '8px 16px', height: '40px' }}>Clear</button>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>Retrieving ledger documents...</div>
      ) : (
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Journal Category</th>
                <th>Actor Node</th>
                <th>Description Log Details</th>
                <th>Event Class</th>
              </tr>
            </thead>
            <tbody>
              {fullLogs.map((log, idx) => (
                <tr key={idx}>
                  <td style={{ fontSize: '12px', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                    {new Date(log.timestamp).toLocaleString()}
                  </td>
                  <td style={{ fontWeight: 600 }}>
                    <span style={{
                      color: log.type === 'criminal' ? 'var(--accent-criminals)' :
                             log.type === 'missing' ? 'var(--accent-missing)' :
                             log.type === 'cloak' ? 'var(--accent-cloakroom)' : 'var(--accent-admin)'
                    }}>
                      {log.category}
                    </span>
                  </td>
                  <td style={{ fontSize: '13px' }}>{log.actor}</td>
                  <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{log.details}</td>
                  <td>
                    <span className="badge badge-in_jail" style={{
                      fontSize: '9px',
                      background: log.type === 'criminal' ? 'rgba(239, 68, 68, 0.15)' :
                                  log.type === 'missing' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(59, 130, 246, 0.15)',
                      color: log.type === 'criminal' ? '#ef4444' :
                             log.type === 'missing' ? '#f59e0b' : '#3b82f6',
                      borderColor: log.type === 'criminal' ? '#ef4444' :
                                   log.type === 'missing' ? '#f59e0b' : '#3b82f6',
                    }}>
                      {log.badge?.replace(/_/g, ' ')}
                    </span>
                  </td>
                </tr>
              ))}
              {fullLogs.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      <p>No journal entries registered in this query.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
