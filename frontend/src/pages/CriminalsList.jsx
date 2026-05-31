import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { criminalsAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import { HiOutlineSearch, HiOutlineTrash } from 'react-icons/hi';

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
          <div className="table-container">
            <table className="data-table">
              <thead><tr><th>Photo</th><th>Name</th><th>Crimes</th><th>Status</th><th>Entry Date</th><th>Exit Date</th><th style={{ width: '130px' }}>Action</th></tr></thead>
              <tbody>
                {criminals.map(c => (
                  <tr key={c.id} className="clickable" onClick={() => navigate(`/officer/criminals/${c.id}`)}>
                    <td>{c.main_photo ? <img src={`data:image/jpeg;base64,${c.main_photo}`} className="criminal-photo" alt="" /> : <div className="criminal-photo" style={{ background: 'var(--bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>👤</div>}</td>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>{(c.crimes || []).join(', ') || '—'}</td>
                    <td><span className={`badge badge-${c.status}`}>{c.status?.replace('_', ' ')}</span></td>
                    <td style={{ fontSize: '13px' }}>{c.date_of_entry || '—'}</td>
                    <td style={{ fontSize: '13px' }}>{c.date_of_exit || '—'}</td>
                    <td onClick={e => e.stopPropagation()}>
                      {confirmDeleteId === c.id ? (
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                          <button
                            className="btn btn-danger btn-sm"
                            style={{ fontSize: '11px', padding: '4px 8px' }}
                            onClick={(e) => handleDelete(e, c.id)}
                            disabled={deleting}
                          >
                            {deleting ? '...' : 'Confirm'}
                          </button>
                          <button
                            className="btn btn-outline btn-sm"
                            style={{ fontSize: '11px', padding: '4px 8px' }}
                            onClick={(e) => cancelDelete(e, c.id)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          className="btn btn-outline btn-sm"
                          style={{ color: 'var(--danger)', borderColor: 'var(--danger)', fontSize: '12px' }}
                          onClick={(e) => handleDelete(e, c.id)}
                        >
                          <HiOutlineTrash /> Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {criminals.length === 0 && <tr><td colSpan={7}><div className="empty-state"><div className="empty-icon">📂</div><p>No criminals found</p></div></td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
