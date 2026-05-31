import { useState, useEffect } from 'react';
import { camerasAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import { HiOutlinePlus, HiOutlineTrash } from 'react-icons/hi';

export default function ManageCameras() {
  const [cameras, setCameras] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', location: '', feed_url: '0', lat: 0.0, lng: 0.0, zone_name: '' });

  useEffect(() => { loadCameras(); }, []);
  const loadCameras = () => camerasAPI.getAll().then(({ data }) => setCameras(data)).catch(console.error);

  const handleAdd = async (e) => {
    e.preventDefault();
    try { await camerasAPI.create({ ...form, lat: parseFloat(form.lat), lng: parseFloat(form.lng) }); toast.success('Camera added'); setShowAdd(false); setForm({ name: '', location: '', feed_url: '0', lat: 0.0, lng: 0.0, zone_name: '' }); loadCameras(); }
    catch (err) { toast.error(err.response?.data?.error || 'Failed to add camera'); }
  };

  const toggleActive = async (cam) => {
    try { await camerasAPI.update(cam.id, { is_active: !cam.is_active }); toast.success(cam.is_active ? 'Camera deactivated' : 'Camera activated'); loadCameras(); }
    catch { toast.error('Failed to update'); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this camera?')) return;
    try { await camerasAPI.delete(id); toast.success('Camera deleted'); loadCameras(); }
    catch { toast.error('Failed to delete'); }
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div><h2>Manage Cameras</h2><p>{cameras.length} cameras configured</p></div>
          <button className="btn btn-primary" onClick={() => setShowAdd(true)}><HiOutlinePlus /> Add Camera</button>
        </div>

        <div className="table-container">
          <table className="data-table">
            <thead><tr><th>Name</th><th>Location</th><th>Coordinates</th><th>Feed URL</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {cameras.map(c => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.name}</td>
                  <td style={{ color: 'var(--text-secondary)' }}>{c.location}</td>
                  <td style={{ fontSize: '12px' }}>{c.lat?.toFixed(4)}, {c.lng?.toFixed(4)}</td>
                  <td><code style={{ background: 'var(--bg-secondary)', padding: '2px 8px', borderRadius: '4px', fontSize: '12px' }}>{c.feed_url}</code></td>
                  <td><span className={`badge ${c.is_active ? 'badge-active' : 'badge-inactive'}`}>{c.is_active ? 'Active' : 'Inactive'}</span></td>
                  <td style={{ display: 'flex', gap: '8px' }}>
                    <button className={`btn btn-sm ${c.is_active ? 'btn-outline' : 'btn-success'}`} onClick={() => toggleActive(c)}>{c.is_active ? 'Deactivate' : 'Activate'}</button>
                    <button className="btn btn-danger btn-sm" onClick={() => handleDelete(c.id)}><HiOutlineTrash /></button>
                  </td>
                </tr>
              ))}
              {cameras.length === 0 && <tr><td colSpan={5}><div className="empty-state"><div className="empty-icon">📹</div><p>No cameras configured yet</p></div></td></tr>}
            </tbody>
          </table>
        </div>

        {showAdd && (
          <div className="modal-overlay" onClick={() => setShowAdd(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <h3>Add New Camera</h3>
              <form onSubmit={handleAdd}>
                <div className="form-group"><label className="form-label">Camera Name *</label><input className="form-input" value={form.name} onChange={e => setForm({...form, name: e.target.value})} placeholder="e.g. Main Entrance Camera" required /></div>
                <div className="form-group"><label className="form-label">Location</label><input className="form-input" value={form.location} onChange={e => setForm({...form, location: e.target.value})} placeholder="e.g. Building A, Gate 1" /></div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <div className="form-group" style={{ flex: 1 }}><label className="form-label">Latitude</label><input className="form-input" type="number" step="any" value={form.lat} onChange={e => setForm({...form, lat: e.target.value})} /></div>
                  <div className="form-group" style={{ flex: 1 }}><label className="form-label">Longitude</label><input className="form-input" type="number" step="any" value={form.lng} onChange={e => setForm({...form, lng: e.target.value})} /></div>
                </div>
                <div className="form-group"><label className="form-label">Zone Name</label><input className="form-input" value={form.zone_name} onChange={e => setForm({...form, zone_name: e.target.value})} placeholder="e.g. West Wing" /></div>
                <div className="form-group"><label className="form-label">Feed URL</label><input className="form-input" value={form.feed_url} onChange={e => setForm({...form, feed_url: e.target.value})} placeholder="0 for webcam, or RTSP URL" /><p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>Use "0" for local webcam, or paste an RTSP URL for IP cameras</p></div>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-outline" onClick={() => setShowAdd(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary">Add Camera</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
