import { useState } from 'react';
import { criminalsAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import { HiOutlineSearch } from 'react-icons/hi';

export default function UpdateStatus() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('released');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSearch = async () => {
    if (!query.trim()) return;
    try {
      const { data } = await criminalsAPI.search(query);
      setResults(data);
      if (data.length === 0) toast.info('No criminals found');
    } catch { toast.error('Search failed'); }
  };

  const handleUpdate = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await criminalsAPI.updateStatus(selected.id, { status, date, notes });
      toast.success('Status updated successfully');
      setSelected(null);
      setNotes('');
      setResults([]);
      setQuery('');
    } catch (err) { toast.error(err.response?.data?.error || 'Update failed'); }
    finally { setSaving(false); }
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header"><h2>Update Criminal Status</h2><p>Search and update criminal status records</p></div>
        <div className="card" style={{ maxWidth: '700px' }}>
          <div className="form-group">
            <label className="form-label">Search Criminal</label>
            <div style={{ display: 'flex', gap: '10px' }}>
              <input className="form-input" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name or ID..." onKeyDown={e => e.key === 'Enter' && handleSearch()} />
              <button className="btn btn-primary" onClick={handleSearch}><HiOutlineSearch /></button>
            </div>
          </div>

          {results.length > 0 && !selected && (
            <div style={{ marginBottom: '20px' }}>
              <label className="form-label">Select Criminal</label>
              {results.map(c => (
                <div key={c.id} onClick={() => { setSelected(c); setStatus(c.status); }} className="card" style={{ display: 'flex', alignItems: 'center', gap: '14px', cursor: 'pointer', padding: '12px', marginBottom: '8px' }}>
                  {c.main_photo ? <img src={`data:image/jpeg;base64,${c.main_photo}`} className="criminal-photo" alt="" /> : <div className="criminal-photo" style={{ background: 'var(--bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px' }}>👤</div>}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{c.name}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Crimes: {(c.crimes || []).join(', ')}</div>
                  </div>
                  <span className={`badge badge-${c.status}`}>{c.status}</span>
                </div>
              ))}
            </div>
          )}

          {selected && (
            <>
              <div style={{ padding: '14px', background: 'var(--bg-secondary)', borderRadius: '12px', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '14px' }}>
                {selected.main_photo ? <img src={`data:image/jpeg;base64,${selected.main_photo}`} className="criminal-photo" alt="" /> : <div className="criminal-photo" style={{ background: 'var(--bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>👤</div>}
                <div><div style={{ fontWeight: 700 }}>{selected.name}</div><div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Current: <span className={`badge badge-${selected.status}`}>{selected.status}</span></div></div>
                <button className="btn btn-outline btn-sm" style={{ marginLeft: 'auto' }} onClick={() => { setSelected(null); setResults([]); }}>Change</button>
              </div>

              <div className="form-group">
                <label className="form-label">New Status</label>
                <select className="form-select" value={status} onChange={e => setStatus(e.target.value)}>
                  <option value="in_jail">In Jail</option><option value="released">Released</option>
                  <option value="bail">Bail</option><option value="escaped">Escaped</option>
                </select>
              </div>
              <div className="form-group"><label className="form-label">Date</label><input className="form-input" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
              <div className="form-group"><label className="form-label">Notes</label><textarea className="form-textarea" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Enter notes about this status change..." /></div>
              <button className="btn btn-primary" onClick={handleUpdate} disabled={saving}>{saving ? <><span className="spinner" /> Updating...</> : 'Update Status'}</button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
