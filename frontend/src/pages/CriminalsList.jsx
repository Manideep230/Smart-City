import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { criminalsAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import { HiOutlineSearch, HiOutlineTrash } from 'react-icons/hi';

/** Safely renders a base64 mugshot with MIME-type auto-detection and clean fallback */
function PhotoCard({ photo, label, labelColor = 'rgba(220,38,38,0.95)' }) {
  const [broken, setBroken] = useState(false);

  // Reset broken state when photo changes
  useEffect(() => { setBroken(false); }, [photo]);

  const getSrc = (b64) => {
    if (!b64) return null;
    if (b64.startsWith('data:')) return b64;
    // Auto-detect MIME type from magic bytes
    if (b64.startsWith('/9j/')) return `data:image/jpeg;base64,${b64}`;
    if (b64.startsWith('iVBOR')) return `data:image/png;base64,${b64}`;
    if (b64.startsWith('UklGR')) return `data:image/webp;base64,${b64}`;
    return `data:image/jpeg;base64,${b64}`; // fallback
  };

  const src = getSrc(photo);

  return (
    <>
      {src && !broken ? (
        <img
          src={src}
          alt={label}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          onError={() => setBroken(true)}
        />
      ) : (
        <div style={{
          width: '100%', height: '100%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '38px', background: 'var(--bg-secondary)'
        }}>👤</div>
      )}
      <span style={{
        position: 'absolute', bottom: '4px', left: '4px',
        background: labelColor, color: '#fff',
        fontSize: '8px', fontWeight: 700, padding: '2px 6px',
        borderRadius: '4px', textTransform: 'uppercase', letterSpacing: '0.5px'
      }}>{label}</span>
    </>
  );
}

export default function CriminalsList() {
  const [criminals, setCriminals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ status: '', crime: '', search: '', date_from: '', date_to: '' });
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();

  useEffect(() => { loadCriminals(); }, []);

  const loadCriminals = async (f) => {
    setLoading(true);
    try {
      const params = f || filters;
      const clean = Object.fromEntries(Object.entries(params).filter(([,v]) => v));
      const { data } = await criminalsAPI.getAll(clean);
      setCriminals(data);
    } catch (err) { console.error(err); } finally { setLoading(false); }
  };

  const handleFilter = () => loadCriminals();
  const clearFilters = () => { const f = { status: '', crime: '', search: '', date_from: '', date_to: '' }; setFilters(f); loadCriminals(f); };

  const handleDelete = async (e, id) => {
    e.stopPropagation(); // Prevent row click / navigation
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id); // First click — ask for confirmation
      return;
    }
    setDeleting(true);
    try {
      await criminalsAPI.delete(id);
      setCriminals(prev => prev.filter(c => c.id !== id));
      toast.success('Criminal record deleted.');
      setConfirmDeleteId(null);
    } catch (err) {
      toast.error('Failed to delete record.');
    } finally {
      setDeleting(false);
    }
  };

  const cancelDelete = (e, id) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
  };

  const handleRowClick = (id) => {
    const isAdmin = window.location.pathname.startsWith('/admin');
    navigate(isAdmin ? `/admin/criminals/${id}` : `/officer/criminals/${id}`);
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header"><h2>Criminals Database</h2><p>{criminals.length} records found</p></div>

        <div className="filters-bar">
          <div className="form-group"><label className="form-label">Search</label><input className="form-input" placeholder="Name..." value={filters.search} onChange={e => setFilters({...filters, search: e.target.value})} /></div>
          <div className="form-group"><label className="form-label">Status</label>
            <select className="form-select" value={filters.status} onChange={e => setFilters({...filters, status: e.target.value})}>
              <option value="">All</option><option value="in_jail">In Jail</option><option value="released">Released</option><option value="bail">Bail</option><option value="escaped">Escaped</option>
            </select></div>
          <div className="form-group"><label className="form-label">Crime Type</label><input className="form-input" placeholder="Crime..." value={filters.crime} onChange={e => setFilters({...filters, crime: e.target.value})} /></div>
          <div className="form-group"><label className="form-label">From</label><input className="form-input" type="date" value={filters.date_from} onChange={e => setFilters({...filters, date_from: e.target.value})} /></div>
          <div className="form-group"><label className="form-label">To</label><input className="form-input" type="date" value={filters.date_to} onChange={e => setFilters({...filters, date_to: e.target.value})} /></div>
          <button className="btn btn-primary btn-sm" onClick={handleFilter}><HiOutlineSearch /> Filter</button>
          <button className="btn btn-outline btn-sm" onClick={clearFilters}>Clear</button>
        </div>

        {loading ? <div className="loading-screen"><div className="spinner" /><p>Loading...</p></div> : (
          <div className="grid-3" style={{ marginTop: '20px' }}>
            {criminals.map(c => (
              <div 
                key={c.id} 
                className="card"
                style={{ 
                  display: 'flex', 
                  gap: '16px', 
                  padding: '16px', 
                  cursor: 'pointer',
                  alignItems: 'stretch'
                }}
                onClick={() => handleRowClick(c.id)}
              >
                <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                  <div style={{ position: 'relative', width: '96px', height: '128px', borderRadius: '8px', overflow: 'hidden', flexShrink: 0, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                    <PhotoCard photo={c.main_photo} label="MUGSHOT" labelColor="rgba(220,38,38,0.95)" />
                  </div>
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '4px' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <h3 style={{ 
                          fontSize: '15px', 
                          fontWeight: '700', 
                          color: 'var(--text-primary)', 
                          margin: 0, 
                          textOverflow: 'ellipsis', 
                          overflow: 'hidden', 
                          whiteSpace: 'nowrap' 
                        }}>{c.name}</h3>
                        <p style={{ 
                          fontSize: '11px', 
                          color: 'var(--danger)', 
                          fontFamily: 'monospace', 
                          margin: '2px 0 0 0', 
                          textOverflow: 'ellipsis', 
                          overflow: 'hidden', 
                          whiteSpace: 'nowrap' 
                        }}>{c.person_id || `ID: ${c.id}`}</p>
                      </div>
                      <div onClick={e => e.stopPropagation()}>
                        {confirmDeleteId === c.id ? (
                          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                            <button
                              className="btn btn-danger btn-sm"
                              style={{ fontSize: '10px', padding: '2px 6px' }}
                              onClick={(e) => handleDelete(e, c.id)}
                              disabled={deleting}
                            >
                              Confirm
                            </button>
                            <button
                              className="btn btn-outline btn-sm"
                              style={{ fontSize: '10px', padding: '2px 6px' }}
                              onClick={(e) => cancelDelete(e, c.id)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button 
                            onClick={(e) => handleDelete(e, c.id)}
                            style={{ 
                              color: 'var(--text-muted)', 
                              background: 'transparent', 
                              border: 'none', 
                              cursor: 'pointer', 
                              padding: '4px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}
                            title="Delete"
                          >
                            <HiOutlineTrash style={{ width: '16px', height: '16px' }} />
                          </button>
                        )}
                      </div>
                    </div>
                    
                    <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      <div style={{ fontWeight: '600', color: 'var(--danger)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }} title={(c.crimes || []).join(', ')}>
                        Crimes: {(c.crimes || []).join(', ') || 'None specified'}
                      </div>
                      <span className={`badge badge-${c.status}`} style={{ marginTop: '8px', display: 'inline-block' }}>
                        {c.status?.replace('_', ' ').toUpperCase()}
                      </span>
                    </div>
                  </div>
                  
                  <div style={{ 
                    fontSize: '10px', 
                    color: 'var(--text-muted)', 
                    fontFamily: 'monospace', 
                    marginTop: '8px', 
                    borderTop: '1px solid var(--border)', 
                    paddingTop: '8px', 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center' 
                  }}>
                    <span>{c.date_of_entry || 'No entry date'}</span>
                    <span className="badge badge-in_jail" style={{ fontSize: '8px', padding: '2px 6px' }}>Indexed</span>
                  </div>
                </div>
              </div>
            ))}
            {criminals.length === 0 && (
              <div className="empty-state" style={{ gridColumn: '1 / -1', padding: '40px 0' }}>
                <div className="empty-icon" style={{ fontSize: '2rem', marginBottom: '10px' }}>📂</div>
                <p>No criminals found</p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
