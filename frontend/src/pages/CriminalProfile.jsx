import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { criminalsAPI } from '../services/api';
import Navbar from '../components/Navbar';

export default function CriminalProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [criminal, setCriminal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await criminalsAPI.delete(id);
      navigate('/officer/criminals');
    } catch (err) {
      console.error(err);
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  useEffect(() => {
    criminalsAPI.getById(id).then(({ data }) => setCriminal(data)).catch(console.error).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="app-layout"><Navbar /><main className="main-content"><div className="loading-screen"><div className="spinner" /><p>Loading profile...</p></div></main></div>;
  if (!criminal) return <div className="app-layout"><Navbar /><main className="main-content"><div className="empty-state"><p>Criminal not found</p></div></main></div>;

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div><h2>{criminal.name}</h2><p>Criminal Profile — Full Details</p></div>
          <div style={{ display: 'flex', gap: '10px' }}>
            {confirmDelete ? (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span style={{ color: 'var(--danger)', fontSize: '14px', fontWeight: 'bold' }}>Are you sure?</span>
                <button className="btn btn-danger" onClick={handleDelete} disabled={deleting}>{deleting ? 'Deleting...' : 'Yes, Delete'}</button>
                <button className="btn btn-outline" onClick={() => setConfirmDelete(false)} disabled={deleting}>Cancel</button>
              </div>
            ) : (
              <button className="btn btn-outline" onClick={() => setConfirmDelete(true)} style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>Delete Record</button>
            )}
            <Link to="/officer/criminals" className="btn btn-outline">← Back to List</Link>
          </div>
        </div>

        <div className="profile-header">
          {criminal.main_photo ? <img src={`data:image/jpeg;base64,${criminal.main_photo}`} className="criminal-photo-lg" alt="" /> : <div className="criminal-photo-lg" style={{ background: 'var(--bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '64px' }}>👤</div>}
          <div className="profile-details">
            <h2>{criminal.name}</h2>
            <span className={`badge badge-${criminal.status}`} style={{ marginBottom: '12px', display: 'inline-block' }}>{criminal.status?.replace('_', ' ')}</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '14px', marginTop: '10px' }}>
              <div><span style={{ color: 'var(--text-muted)' }}>Crimes:</span> {(criminal.crimes || []).join(', ') || '—'}</div>
              <div><span style={{ color: 'var(--text-muted)' }}>Entry:</span> {criminal.date_of_entry || '—'}</div>
              <div><span style={{ color: 'var(--text-muted)' }}>Exit:</span> {criminal.date_of_exit || '—'}</div>
              <div><span style={{ color: 'var(--text-muted)' }}>Encodings:</span> {criminal.encoding_count || 0}</div>
              {criminal.contact_details?.phone && <div><span style={{ color: 'var(--text-muted)' }}>Phone:</span> {criminal.contact_details.phone}</div>}
              {criminal.contact_details?.email && <div><span style={{ color: 'var(--text-muted)' }}>Email:</span> {criminal.contact_details.email}</div>}
              {criminal.contact_details?.address && <div style={{ gridColumn: '1/3' }}><span style={{ color: 'var(--text-muted)' }}>Address:</span> {criminal.contact_details.address}</div>}
            </div>
            {criminal.additional_details && Object.keys(criminal.additional_details).length > 0 && (
              <div style={{ marginTop: '12px' }}>
                <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>Additional Details:</span>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
                  {Object.entries(criminal.additional_details).map(([k, v]) => <span key={k} className="badge" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>{k}: {v}</span>)}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="grid-2">
          {/* Status Timeline */}
          <div className="card">
            <h3 style={{ marginBottom: '16px' }}>📋 Status Timeline</h3>
            {criminal.status_history?.length > 0 ? (
              <div className="timeline">
                {criminal.status_history.map((h, i) => (
                  <div key={i} className="timeline-item">
                    <div className="timeline-status"><span className={`badge badge-${h.status}`}>{h.status?.replace('_', ' ')}</span></div>
                    <div className="timeline-date">{h.date} — {new Date(h.updated_at).toLocaleDateString()}</div>
                    {h.notes && <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '6px' }}>{h.notes}</p>}
                  </div>
                ))}
              </div>
            ) : <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>No status changes recorded</p>}
          </div>

          {/* Sightings */}
          <div className="card">
            <h3 style={{ marginBottom: '16px' }}>👁️ Sighting History</h3>
            {criminal.sightings?.length > 0 ? (
              <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                {criminal.sightings.map((s, i) => (
                  <div key={i} className="alert-card" style={{ borderLeftColor: 'var(--accent)' }}>
                    {s.snapshot_image ? <img src={`data:image/jpeg;base64,${s.snapshot_image}`} alt="" style={{ width: '64px', height: '64px', borderRadius: '8px', objectFit: 'cover' }} /> : <div style={{ width: 64, height: 64, background: 'var(--bg-input)', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>📷</div>}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '13px' }}>📍 {s.location || s.camera_location || 'Unknown'}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{new Date(s.timestamp).toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>No sightings recorded</p>}
          </div>
        </div>

        {/* Captured Face Images */}
        {criminal.captured_face_images?.length > 0 && (
          <div className="card" style={{ marginTop: '20px' }}>
            <h3 style={{ marginBottom: '16px' }}>📸 Captured Face Images ({criminal.captured_face_images.length})</h3>
            <div className="images-gallery">
              {criminal.captured_face_images.map((img, i) => <img key={i} src={`data:image/jpeg;base64,${img}`} alt={`Face ${i + 1}`} />)}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
