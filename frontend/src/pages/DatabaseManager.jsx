import { useState, useEffect, useRef } from 'react';
import { dbAdminAPI } from '../services/api';
import { toast } from 'react-toastify';
import {
  HiOutlineDatabase, HiOutlineCloudUpload, HiOutlineCloudDownload,
  HiOutlineRefresh, HiOutlineTrash, HiOutlineExclamation
} from 'react-icons/hi';

export default function DatabaseManager() {
  const [stats, setStats] = useState({
    criminals: 0,
    sightings: 0,
    users: 0,
    lockers: 0,
    cloak_sessions: 0,
    cloak_audit_log: 0,
    pods: 0,
    pod_sessions: 0,
    pod_audit_log: 0
  });
  const [loading, setLoading] = useState(true);
  const [reindexing, setReindexing] = useState(false);
  const [clearingSightings, setClearingSightings] = useState(false);
  const [clearingCloakroom, setClearingCloakroom] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Double confirmation modals
  const [confirmAction, setConfirmAction] = useState(null); // 'sightings' | 'cloakroom' | null
  const [confirmText, setConfirmText] = useState('');
  const fileInputRef = useRef(null);

  // User management states
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userFilters, setUserFilters] = useState({ search: '', role: '', status: '' });
  const [resetUser, setResetUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');

  const loadUsers = async () => {
    try {
      setUsersLoading(true);
      const cleanFilters = Object.fromEntries(
        Object.entries(userFilters).filter(([, v]) => v)
      );
      const res = await dbAdminAPI.getUsers(cleanFilters);
      setUsers(res.data || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load user accounts list');
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    const handler = setTimeout(() => {
      loadUsers();
    }, 300);
    return () => clearTimeout(handler);
  }, [userFilters]);

  const executePasswordReset = async () => {
    if (!resetUser) return;
    try {
      await dbAdminAPI.resetPassword(resetUser.id, newPassword);
      toast.success(`Password for ${resetUser.name} successfully updated!`);
      setResetUser(null);
      setNewPassword('');
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || 'Failed to update user password');
    }
  };

  const clearUserFilters = () => {
    setUserFilters({ search: '', role: '', status: '' });
  };

  const loadStats = async () => {
    try {
      setLoading(true);
      const res = await dbAdminAPI.getStats();
      setStats(res.data);
    } catch (err) {
      console.error(err);
      toast.error('Failed to retrieve database diagnostics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  // Export database to a local file
  const handleExport = async () => {
    try {
      toast.info('Assembling database dump...');
      const res = await dbAdminAPI.export();
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = url;
      link.download = `criminal_watch_backup_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      
      toast.success('Database export completed successfully!');
    } catch (err) {
      toast.error('Failed to export database backup');
    }
  };

  // Import / Restore database from a uploaded file
  const handleImportClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const jsonData = JSON.parse(event.target.result);
        if (!jsonData.users || !jsonData.criminals) {
          toast.error('Invalid backup format. Must contain users and criminals collections.');
          return;
        }

        const doubleCheck = window.confirm('WARNING: Importing a backup file will completely overwrite all existing database collections. Do you wish to proceed?');
        if (!doubleCheck) return;

        setRestoring(true);
        toast.info('Restoring collections and reindexing Milvus vectors...');
        await dbAdminAPI.import(jsonData);
        toast.success('Database and biometric index restored successfully!');
        loadStats();
      } catch (err) {
        toast.error('Failed to parse and upload restore data');
      } finally {
        setRestoring(false);
        e.target.value = ''; // Reset input
      }
    };
    reader.readAsText(file);
  };

  // Reindex Milvus vector memory
  const handleReindex = async () => {
    try {
      setReindexing(true);
      toast.info('Starting Milvus biometric reindexing...');
      const res = await dbAdminAPI.reindexMilvus();
      toast.success(res.data.message || 'Milvus index successfully rebuilt!');
      loadStats();
    } catch (err) {
      toast.error('Failed to rebuild biometric index');
    } finally {
      setReindexing(false);
    }
  };

  // Confirm Wipes
  const executeWipe = async () => {
    if (confirmAction === 'sightings') {
      if (confirmText !== 'PURGE') {
        toast.error('Incorrect confirmation keyword.');
        return;
      }
      try {
        setClearingSightings(true);
        await dbAdminAPI.clearSightings();
        toast.success('Sightings history cleared successfully!');
        loadStats();
      } catch (err) {
        toast.error('Failed to clear sightings logs');
      } finally {
        setClearingSightings(false);
        setConfirmAction(null);
        setConfirmText('');
      }
    } else if (confirmAction === 'cloakroom') {
      if (confirmText !== 'WIPE') {
        toast.error('Incorrect confirmation keyword.');
        return;
      }
      try {
        setClearingCloakroom(true);
        await dbAdminAPI.clearCloakroom();
        toast.success('Cloakroom & Pod sessions cleared, lockers and pods reset!');
        loadStats();
      } catch (err) {
        toast.error('Failed to reset cloakroom');
      } finally {
        setClearingCloakroom(false);
        setConfirmAction(null);
        setConfirmText('');
      }
    }
  };

  return (
    <>
      <div className="page-header">
        <h2>Database Manager</h2>
        <p>Full administrative controls for MongoDB collections and Milvus index synchronization</p>
      </div>

      {/* Diagnostic counters grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', marginBottom: '30px' }}>
        {[
          { label: 'Registered Criminals', value: stats.criminals, icon: '👤', color: 'var(--accent)' },
          { label: 'Biometric Sightings', value: stats.sightings, icon: '🚨', color: 'var(--danger)' },
          { label: 'Registered Officers', value: stats.users, icon: '👮', color: 'var(--success)' },
          { label: 'Total Lockers', value: stats.lockers, icon: '🗄️', color: '#7c3aed' },
          { label: 'Active Storage Sessions', value: stats.cloak_sessions, icon: '📋', color: '#d97706' },
          { label: 'Locker Audit Logs', value: stats.cloak_audit_log, icon: '📝', color: 'var(--text-muted)' },
          { label: 'Total Pods', value: stats.pods, icon: '📟', color: '#2563eb' },
          { label: 'Active Pod Sessions', value: stats.pod_sessions, icon: '📥', color: '#06b6d4' },
          { label: 'Pod Audit Logs', value: stats.pod_audit_log, icon: '🔍', color: 'var(--text-muted)' }
        ].map((item, i) => (
          <div key={i} className="card" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '20px' }}>
            <div style={{ fontSize: '32px', opacity: 0.8 }}>{item.icon}</div>
            <div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: item.color }}>{loading ? '...' : item.value}</div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{item.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid-2">
        {/* Backups & Biometric Reindexing Panel */}
        <div className="card">
          <h3>💾 Backups & Indexing Controls</h3>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px', lineHeight: '1.5' }}>
            Manage system restoration files and synchronize local face embeddings directly with the vector database.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Export */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px', background: 'var(--bg-primary)', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <div>
                <strong style={{ display: 'block', fontSize: '13px' }}>Export Full Database</strong>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Downloads a complete JSON backup of all collections.</span>
              </div>
              <button className="btn btn-primary btn-sm" onClick={handleExport} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <HiOutlineCloudDownload style={{ fontSize: '16px' }} /> Export
              </button>
            </div>

            {/* Import */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px', background: 'var(--bg-primary)', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <div>
                <strong style={{ display: 'block', fontSize: '13px' }}>Restore Database Backup</strong>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Overwrites current database collections with a backup file.</span>
              </div>
              <div>
                <input type="file" ref={fileInputRef} style={{ display: 'none' }} accept=".json" onChange={handleFileChange} />
                <button className="btn btn-outline btn-sm" onClick={handleImportClick} disabled={restoring} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <HiOutlineCloudUpload style={{ fontSize: '16px' }} /> {restoring ? 'Restoring...' : 'Restore'}
                </button>
              </div>
            </div>

            {/* Re-index Milvus */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px', background: 'var(--bg-primary)', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <div>
                <strong style={{ display: 'block', fontSize: '13px' }}>Rebuild Milvus Index</strong>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Synchronizes and rebuilds all registered faces in the vector database.</span>
              </div>
              <button className="btn btn-outline btn-sm" onClick={handleReindex} disabled={reindexing} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <HiOutlineRefresh style={{ fontSize: '16px', animation: reindexing ? 'spin 1.5s infinite linear' : 'none' }} /> {reindexing ? 'Reindexing...' : 'Reindex'}
              </button>
            </div>
          </div>
        </div>

        {/* Emergency Purge operations */}
        <div className="card" style={{ borderColor: 'rgba(239, 68, 68, 0.2)' }}>
          <h3 style={{ color: 'var(--danger)' }}>🚨 Emergency Database Purges</h3>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px', lineHeight: '1.5' }}>
            Destructive actions to wipe logs and reset system states. These actions require typed authorization keywords to proceed.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Wipe Sightings */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px', background: 'rgba(239, 68, 68, 0.03)', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.15)' }}>
              <div>
                <strong style={{ display: 'block', fontSize: '13px', color: 'var(--danger)' }}>Clear Sightings History</strong>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Deletes all CCTV biometric match logs. Profiles will not be affected.</span>
              </div>
              <button className="btn btn-danger btn-sm" onClick={() => setConfirmAction('sightings')} disabled={clearingSightings} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <HiOutlineTrash /> Clear Logs
              </button>
            </div>

            {/* Reset Cloakroom & Pods */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px', background: 'rgba(245, 158, 11, 0.03)', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.15)' }}>
              <div>
                <strong style={{ display: 'block', fontSize: '13px', color: 'var(--warning)' }}>Reset Smart Cloakroom & Pods</strong>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Clears all locker & pod sessions, logs, and marks all cabins/pods available.</span>
              </div>
              <button className="btn btn-danger btn-sm" onClick={() => setConfirmAction('cloakroom')} disabled={clearingCloakroom} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--warning)', borderColor: 'var(--warning)' }}>
                <HiOutlineTrash /> Reset Systems
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ─── typed confirmation modal ─── */}
      {confirmAction && (
        <div className="modal-overlay" onClick={() => setConfirmAction(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ border: '2px solid var(--danger)', maxWidth: '440px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--danger)', marginBottom: 12 }}>
              <HiOutlineExclamation style={{ fontSize: '28px' }} />
              <h3 style={{ margin: 0 }}>Authorize Wipe Action</h3>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: 16, lineHeight: '1.4' }}>
              This is a destructive action that will delete database records permanently.
              Type <strong>{confirmAction === 'sightings' ? 'PURGE' : 'WIPE'}</strong> in the field below to authorize.
            </p>
            <div className="form-group">
              <input
                className="form-input"
                style={{ textTransform: 'uppercase', textAlign: 'center', fontWeight: 'bold', fontSize: '16px', letterSpacing: '2px' }}
                value={confirmText}
                onChange={e => setConfirmText(e.target.value.toUpperCase())}
                placeholder="CONFIRMATION KEYWORD"
                autoFocus
              />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '16px' }}>
              <button type="button" className="btn btn-outline" onClick={() => setConfirmAction(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={executeWipe}
                disabled={confirmText !== (confirmAction === 'sightings' ? 'PURGE' : 'WIPE')}
              >
                Confirm Authorize
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User administration card panel */}
      <div className="card" style={{ marginTop: '30px' }}>
        <h3>👥 User Account Administration</h3>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
          Inspect user account roles, status, and manage authorization credentials.
        </p>

        {/* Filter bar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="form-group" style={{ flex: '1', minWidth: '200px', margin: 0 }}>
            <label className="form-label">Search Users</label>
            <input
              type="text"
              className="form-input"
              value={userFilters.search}
              onChange={e => setUserFilters({ ...userFilters, search: e.target.value })}
              placeholder="Search by name or email..."
              style={{ margin: 0 }}
            />
          </div>
          <div className="form-group" style={{ width: '180px', margin: 0 }}>
            <label className="form-label">Filter Role</label>
            <select
              className="form-input"
              value={userFilters.role}
              onChange={e => setUserFilters({ ...userFilters, role: e.target.value })}
              style={{ margin: 0 }}
            >
              <option value="">All Roles</option>
              <option value="admin">Admin</option>
              <option value="policeman">Policeman</option>
              <option value="cloak_maintainer">Cloak Maintainer</option>
              <option value="pod_maintainer">Pod Maintainer</option>
            </select>
          </div>
          <div className="form-group" style={{ width: '180px', margin: 0 }}>
            <label className="form-label">Filter Status</label>
            <select
              className="form-input"
              value={userFilters.status}
              onChange={e => setUserFilters({ ...userFilters, status: e.target.value })}
              style={{ margin: 0 }}
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <button className="btn btn-outline" onClick={clearUserFilters} style={{ height: '40px', padding: '0 16px' }}>
            Clear Filters
          </button>
        </div>

        {/* User list table */}
        {usersLoading ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-secondary)' }}>Loading user records...</div>
        ) : (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User ID</th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Password Hash (Bcrypt)</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id}>
                    <td style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--text-muted)' }}>{u.id}</td>
                    <td style={{ fontWeight: 600 }}>{u.name}</td>
                    <td>{u.email}</td>
                    <td style={{ textTransform: 'capitalize' }}>
                      <span className="badge" style={{
                        background: u.role === 'admin' ? 'rgba(239, 68, 68, 0.1)' :
                                    u.role === 'policeman' ? 'rgba(16, 185, 129, 0.1)' :
                                    u.role === 'pod_maintainer' ? 'rgba(124, 58, 237, 0.1)' : 'rgba(59, 130, 246, 0.1)',
                        color: u.role === 'admin' ? '#ef4444' :
                               u.role === 'policeman' ? '#10b981' :
                               u.role === 'pod_maintainer' ? '#7c3aed' : '#3b82f6',
                        borderColor: u.role === 'admin' ? '#ef4444' :
                                     u.role === 'policeman' ? '#10b981' :
                                     u.role === 'pod_maintainer' ? '#7c3aed' : '#3b82f6'
                      }}>
                        {u.role?.replace('_', ' ')}
                      </span>
                    </td>
                    <td>
                      <span className="badge" style={{
                        background: u.is_active ? 'rgba(16, 185, 129, 0.1)' : 'rgba(107, 114, 128, 0.1)',
                        color: u.is_active ? '#10b981' : '#6b7280',
                        borderColor: u.is_active ? '#10b981' : '#6b7280'
                      }}>
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--text-secondary)', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={u.password_hash}>
                      {u.password_hash || 'N/A'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          setResetUser(u);
                          setNewPassword('');
                        }}
                      >
                        Reset Password
                      </button>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      No user accounts found matching current query filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ─── reset password modal ─── */}
      {resetUser && (
        <div className="modal-overlay" onClick={() => setResetUser(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '400px' }}>
            <h3>Reset User Password</h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
              Set a secure new password for <strong>{resetUser.name}</strong> ({resetUser.email}).
            </p>
            <div className="form-group">
              <label className="form-label">New Password</label>
              <input
                type="password"
                className="form-input"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="Enter at least 6 characters"
                autoFocus
              />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
              <button className="btn btn-outline" onClick={() => setResetUser(null)}>Cancel</button>
              <button
                className="btn btn-primary"
                onClick={executePasswordReset}
                disabled={newPassword.length < 6}
              >
                Save New Password
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
