import { useState, useEffect } from 'react';
import { sightingsAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { HiOutlineSearch } from 'react-icons/hi';

export default function SightingsLog() {
  const [sightings, setSightings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ criminal_id: '', camera_id: '', date_from: '', date_to: '' });

  useEffect(() => { loadSightings(); }, []);

  const loadSightings = async (f) => {
    setLoading(true);
    try {
      const params = f || filters;
      const clean = Object.fromEntries(Object.entries(params).filter(([,v]) => v));
      const { data } = await sightingsAPI.getAll(clean);
      setSightings(data);
    } catch (err) { console.error(err); } finally { setLoading(false); }
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header"><h2>Sightings Log</h2><p>{sightings.length} detection events</p></div>

        <div className="filters-bar">
          <div className="form-group"><label className="form-label">From</label><input className="form-input" type="date" value={filters.date_from} onChange={e => setFilters({...filters, date_from: e.target.value})} /></div>
          <div className="form-group"><label className="form-label">To</label><input className="form-input" type="date" value={filters.date_to} onChange={e => setFilters({...filters, date_to: e.target.value})} /></div>
          <button className="btn btn-primary btn-sm" onClick={() => loadSightings()}><HiOutlineSearch /> Filter</button>
          <button className="btn btn-outline btn-sm" onClick={() => { setFilters({ criminal_id: '', camera_id: '', date_from: '', date_to: '' }); loadSightings({}); }}>Clear</button>
        </div>

        {loading ? <div className="loading-screen"><div className="spinner" /><p>Loading sightings...</p></div> : (
          <div className="table-container">
            <table className="data-table">
              <thead><tr><th>Snapshot</th><th>Criminal</th><th>Crimes</th><th>Status</th><th>Location</th><th>Date / Time</th></tr></thead>
              <tbody>
                {sightings.map(s => (
                  <tr key={s.id}>
                    <td>{s.snapshot_image ? <img src={`data:image/jpeg;base64,${s.snapshot_image}`} className="criminal-photo" alt="" /> : <div className="criminal-photo" style={{ background: 'var(--bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>📷</div>}</td>
                    <td style={{ fontWeight: 600 }}>{s.criminal_name}</td>
                    <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{(s.criminal_crimes || []).join(', ') || '—'}</td>
                    <td><span className={`badge badge-${s.criminal_status}`}>{s.criminal_status?.replace('_', ' ')}</span></td>
                    <td style={{ fontSize: '13px' }}>📍 {s.camera_location || s.location || '—'}</td>
                    <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{new Date(s.timestamp).toLocaleString()}</td>
                  </tr>
                ))}
                {sightings.length === 0 && <tr><td colSpan={6}><div className="empty-state"><div className="empty-icon">🔍</div><p>No sightings recorded yet</p></div></td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
