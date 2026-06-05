import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { criminalsAPI, sightingsAPI } from '../services/api';
import { toast } from 'react-toastify';
import {
  HiOutlineSearch, HiOutlineTrash, HiOutlinePlus, HiOutlineCamera,
  HiOutlineUsers, HiOutlineUserAdd, HiOutlineEye
} from 'react-icons/hi';

function PhotoCard({ photo, label, labelColor = 'rgba(217,119,6,0.95)' }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [photo]);

  const getSrc = (b64) => {
    if (!b64) return null;
    if (b64.startsWith('data:')) return b64;
    if (b64.startsWith('/9j/')) return `data:image/jpeg;base64,${b64}`;
    if (b64.startsWith('iVBOR')) return `data:image/png;base64,${b64}`;
    if (b64.startsWith('UklGR')) return `data:image/webp;base64,${b64}`;
    return `data:image/jpeg;base64,${b64}`;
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

export default function MissingControl() {
  const [activeTab, setActiveTab] = useState('database');
  const navigate = useNavigate();

  // Tab 1: Database list states
  const [missingPersons, setMissingPersons] = useState([]);
  const [loadingDb, setLoadingDb] = useState(true);
  const [dbFilters, setDbFilters] = useState({ status: '', search: '' });
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Tab 2: Registration form states
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [photoMode, setPhotoMode] = useState('capture');
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [stream, setStream] = useState(null);
  const [form, setForm] = useState({
    name: '', age: '', phone: '', main_photo: ''
  });

  // Tab 3: Sighting log states
  const [sightings, setSightings] = useState([]);
  const [loadingSightings, setLoadingSightings] = useState(true);
  const [logFilters, setLogFilters] = useState({ date_from: '', date_to: '' });

  // Handle Tab Switch
  useEffect(() => {
    if (activeTab === 'database') {
      loadMissing();
    } else if (activeTab === 'logs') {
      loadSightings();
    }
  }, [activeTab]);

  // Load missing persons
  const loadMissing = async (f) => {
    setLoadingDb(true);
    try {
      const params = f || dbFilters;
      const clean = {
        ...Object.fromEntries(Object.entries(params).filter(([,v]) => v)),
        is_missing_person: true
      };
      const { data } = await criminalsAPI.getAll(clean);
      setMissingPersons(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDb(false);
    }
  };

  const handleFilterDb = () => loadMissing();
  const clearFiltersDb = () => {
    const f = { status: '', search: '' };
    setDbFilters(f);
    loadMissing(f);
  };

  const handleDelete = async (e, id) => {
    e.stopPropagation();
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setDeleting(true);
    try {
      await criminalsAPI.delete(id);
      setMissingPersons(prev => prev.filter(c => c.id !== id));
      toast.success('Missing person profile deleted successfully');
      setConfirmDeleteId(null);
    } catch (err) {
      toast.error('Failed to delete missing person record');
    } finally {
      setDeleting(false);
    }
  };

  const cancelDelete = (e) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
  };

  const handleRowClick = (id) => {
    navigate(`/admin/criminals/${id}`);
  };

  // Registration handlers
  const updateField = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  useEffect(() => {
    if (activeTab === 'register' && step === 2 && !form.main_photo && photoMode === 'capture') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [activeTab, step, form.main_photo, photoMode]);

  const handlePhotoUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        updateField('main_photo', reader.result.split(',')[1]);
      };
      reader.readAsDataURL(file);
    }
  };

  const startCamera = async () => {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      setStream(mediaStream);
      if (videoRef.current) videoRef.current.srcObject = mediaStream;
    } catch (err) {
      toast.error('Unable to access video capture devices');
    }
  };

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
      setStream(null);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    updateField('main_photo', dataUrl.split(',')[1]);
    stopCamera();
  };

  const handleSaveInfo = async () => {
    if (!form.name.trim()) { toast.error('Full Name is required'); return; }
    if (!form.age) { toast.error('Age is required'); return; }
    if (!form.phone.trim()) { toast.error('Mobile number is required'); return; }
    if (!form.main_photo) { toast.error('Mugshot photo is required'); return; }
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        age: parseInt(form.age),
        contact_details: { phone: form.phone },
        status: 'missing',
        is_missing_person: true,
        main_photo: form.main_photo
      };
      await criminalsAPI.create(payload);
      toast.success('Missing person registered successfully!');
      // Reset form and return to db tab
      setForm({
        name: '', age: '', phone: '', main_photo: ''
      });
      setStep(1);
      setActiveTab('database');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to register missing person profile');
    } finally {
      setSaving(false);
    }
  };

  // Load sightings logs (filtered for missing persons)
  const loadSightings = async (f) => {
    setLoadingSightings(true);
    try {
      const params = f || logFilters;
      const clean = Object.fromEntries(Object.entries(params).filter(([,v]) => v));
      const { data } = await sightingsAPI.getAll(clean);
      setSightings(data.filter(s => s.criminal_status === 'missing'));
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingSightings(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="page-header">
        <h2>Missing Persons Registry & Search</h2>
        <p>Unified catalog to log lost or missing individuals, index face embeddings, and track location sight hits</p>
      </div>

      {/* Tabs */}
      <div className="tabs-header" style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border)', paddingBottom: '1px' }}>
        <button
          className={`cloak-tab ${activeTab === 'database' ? 'active' : ''}`}
          onClick={() => setActiveTab('database')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineUsers /> Missing Directory
        </button>
        <button
          className={`cloak-tab ${activeTab === 'register' ? 'active' : ''}`}
          onClick={() => setActiveTab('register')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineUserAdd /> Add Missing Person
        </button>
        <button
          className={`cloak-tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineEye /> Sighting Incident Logs
        </button>
      </div>

      {/* TAB 1: Database Directory */}
      {activeTab === 'database' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="filters-bar" style={{ display: 'flex', gap: '12px' }}>
            <div className="form-group" style={{ flex: 1, margin: 0 }}>
              <label className="form-label">Search Query</label>
              <input className="form-input" placeholder="Name or ID..." value={dbFilters.search} onChange={e => setDbFilters({...dbFilters, search: e.target.value})} style={{ margin: 0 }} />
            </div>
            <div className="form-group" style={{ width: '200px', margin: 0 }}>
              <label className="form-label">Search Status</label>
              <select className="form-select" value={dbFilters.status} onChange={e => setDbFilters({...dbFilters, status: e.target.value})} style={{ margin: 0 }}>
                <option value="">All</option>
                <option value="missing">Missing</option>
                <option value="found">Found</option>
              </select>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
              <button className="btn btn-primary" onClick={handleFilterDb} style={{ padding: '8px 16px', height: '40px' }}><HiOutlineSearch /> Filter</button>
              <button className="btn btn-outline" onClick={clearFiltersDb} style={{ padding: '8px 16px', height: '40px' }}>Clear</button>
            </div>
          </div>

          {loadingDb ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>Loading directory...</div>
          ) : (
            <div className="grid-3">
              {missingPersons.map(c => (
                <div key={c.id} className="card" style={{ display: 'flex', gap: '16px', padding: '16px', cursor: 'pointer', alignItems: 'stretch' }} onClick={() => handleRowClick(c.id)}>
                  <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                    <div style={{ position: 'relative', width: '96px', height: '128px', borderRadius: '8px', overflow: 'hidden', flexShrink: 0, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                      <PhotoCard photo={c.main_photo} label="MISSING" />
                    </div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '4px' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <h3 style={{ fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)', margin: 0, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{c.name}</h3>
                          <p style={{ fontSize: '11px', color: 'var(--warning)', fontFamily: 'monospace', margin: '2px 0 0 0', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{c.person_id || `ID: ${c.id}`}</p>
                        </div>
                        <div onClick={e => e.stopPropagation()}>
                          {confirmDeleteId === c.id ? (
                            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                              <button className="btn btn-danger btn-sm" style={{ fontSize: '10px', padding: '2px 6px' }} onClick={(e) => handleDelete(e, c.id)} disabled={deleting}>Confirm</button>
                              <button className="btn btn-outline btn-sm" style={{ fontSize: '10px', padding: '2px 6px' }} onClick={cancelDelete}>Cancel</button>
                            </div>
                          ) : (
                            <button onClick={(e) => handleDelete(e, c.id)} style={{ color: 'var(--text-muted)', background: 'transparent', border: 'none', cursor: 'pointer', padding: '4px' }}>
                              <HiOutlineTrash style={{ width: '16px', height: '16px' }} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                        <div>{c.age ? `${c.age} yrs` : 'Unknown Age'} • {c.contact_details?.phone || 'No Phone'}</div>
                        <span className="badge badge-bail" style={{ marginTop: '8px', display: 'inline-block' }}>
                          {c.status?.toUpperCase() || 'MISSING'}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'monospace', marginTop: '8px', borderTop: '1px solid var(--border)', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>{c.created_at ? c.created_at.substring(0, 10) : 'N/A'}</span>
                      <span className="badge badge-released" style={{ fontSize: '8px', padding: '2px 6px' }}>Indexed</span>
                    </div>
                  </div>
                </div>
              ))}
              {missingPersons.length === 0 && (
                <div style={{ gridColumn: '1 / -1', padding: '60px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
                  <div style={{ fontSize: '2rem', marginBottom: '8px' }}>📂</div>
                  <p>No missing person records cataloged.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Register Missing Person Form */}
      {activeTab === 'register' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', alignItems: 'center' }}>
          <div style={{ width: '100%', maxWidth: '800px', display: 'flex', gap: '8px', marginBottom: '8px' }}>
            {[1, 2].map(s => (
              <div key={s} style={{ flex: 1, height: '4px', borderRadius: '2px', background: s <= step ? 'var(--accent)' : 'var(--border)', transition: 'all 0.3s' }} />
            ))}
          </div>

          <div className="card" style={{ width: '100%', maxWidth: '800px', padding: '28px' }}>
            <h3 style={{ marginTop: 0, marginBottom: '20px' }}>Step {step} of 2 — {step === 1 ? 'Biographical Profile' : 'Facial Template Generation'}</h3>

            {step === 1 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Full Name *</label>
                  <input className="form-input" value={form.name} onChange={e => updateField('name', e.target.value)} placeholder="Full name of the missing individual" />
                </div>

                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">Age *</label>
                    <input className="form-input" type="number" value={form.age} onChange={e => updateField('age', e.target.value)} placeholder="Age in years" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Guardian Mobile Number *</label>
                    <input className="form-input" value={form.phone} onChange={e => updateField('phone', e.target.value)} placeholder="Contact phone number" />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '20px' }}>
                  <button className="btn btn-primary" onClick={() => setStep(2)}>Next: Verify Photo Indexing →</button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginBottom: '10px' }}>
                  <button className={`btn ${photoMode === 'capture' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPhotoMode('capture')}><HiOutlineCamera style={{ marginRight: '6px' }} /> Live Frame Camera</button>
                  <button className={`btn ${photoMode === 'upload' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPhotoMode('upload')}>📁 Local Image File</button>
                </div>

                {photoMode === 'capture' ? (
                  !form.main_photo ? (
                    <div style={{ textAlign: 'center', background: 'var(--bg-secondary)', borderRadius: '12px', padding: '20px', border: '1px solid var(--border)' }}>
                      <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', maxWidth: '500px', borderRadius: '8px', background: '#000', height: '375px', objectFit: 'cover' }} />
                      <div style={{ marginTop: '16px' }}>
                        <button className="btn btn-success" onClick={capturePhoto} style={{ padding: '10px 24px' }}><HiOutlineCamera /> Capture Face Photo</button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ textAlign: 'center', padding: '20px', border: '1px solid var(--border)', borderRadius: '12px', background: 'var(--bg-secondary)' }}>
                      <img src={`data:image/jpeg;base64,${form.main_photo}`} alt="Mugshot" style={{ maxWidth: '100%', maxHeight: '350px', borderRadius: '8px' }} />
                      <div style={{ marginTop: '16px' }}>
                        <button className="btn btn-outline" onClick={() => updateField('main_photo', '')}>📸 Retake Photo</button>
                      </div>
                    </div>
                  )
                ) : (
                  <div style={{ textAlign: 'center', background: 'var(--bg-secondary)', borderRadius: '12px', padding: '30px', border: '2px dashed var(--border)' }}>
                    {!form.main_photo ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '15px' }}>
                        <p style={{ color: 'var(--text-secondary)' }}>Upload a clear facial photo of the missing person.</p>
                        <input type="file" accept="image/*" onChange={handlePhotoUpload} style={{ display: 'none' }} id="photo-upload-miss" />
                        <label htmlFor="photo-upload-miss" className="btn btn-primary" style={{ cursor: 'pointer' }}>📁 Select Image File</label>
                      </div>
                    ) : (
                      <div>
                        <img src={`data:image/jpeg;base64,${form.main_photo}`} alt="Uploaded Preview" style={{ maxWidth: '100%', maxHeight: '350px', borderRadius: '8px' }} />
                        <div style={{ marginTop: '16px' }}>
                          <button className="btn btn-outline" onClick={() => updateField('main_photo', '')}>Remove Image File</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <canvas ref={canvasRef} style={{ display: 'none' }} />

                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px' }}>
                  <button className="btn btn-outline" onClick={() => { stopCamera(); setStep(1); }}>← Back</button>
                  <button className="btn btn-primary" onClick={handleSaveInfo} disabled={saving || !form.main_photo}>
                    {saving ? 'Indexing Vector Database...' : 'Register Profile & Generate Index'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Sightings Logs */}
      {activeTab === 'logs' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="filters-bar" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <div className="form-group" style={{ width: '160px' }}>
              <label className="form-label">Sighting Start</label>
              <input className="form-input" type="date" value={logFilters.date_from} onChange={e => setLogFilters({...logFilters, date_from: e.target.value})} style={{ margin: 0 }} />
            </div>
            <div className="form-group" style={{ width: '160px' }}>
              <label className="form-label">Sighting End</label>
              <input className="form-input" type="date" value={logFilters.date_to} onChange={e => setLogFilters({...logFilters, date_to: e.target.value})} style={{ margin: 0 }} />
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
              <button className="btn btn-primary" onClick={() => loadSightings()} style={{ padding: '8px 16px' }}><HiOutlineSearch /> Filter</button>
              <button className="btn btn-outline" onClick={() => { setLogFilters({ date_from: '', date_to: '' }); loadSightings({}); }} style={{ padding: '8px 16px' }}>Clear</button>
            </div>
          </div>

          {loadingSightings ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>Loading logs...</div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Capture snapshot</th>
                    <th>Individual name</th>
                    <th>Reported age</th>
                    <th>Status state</th>
                    <th>Node location</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {sightings.map(s => (
                    <tr key={s.id}>
                      <td>
                        {s.snapshot_image ? (
                          <img src={`data:image/jpeg;base64,${s.snapshot_image}`} className="criminal-photo" alt="" />
                        ) : (
                          <div className="criminal-photo" style={{ background: 'var(--bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>📷</div>
                        )}
                      </td>
                      <td style={{ fontWeight: 600 }}>{s.criminal_name}</td>
                      <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{s.criminal_age ? `${s.criminal_age} yrs` : '—'}</td>
                      <td><span className="badge badge-bail">MISSING</span></td>
                      <td style={{ fontSize: '13px' }}>📍 {s.camera_location || s.location || '—'}</td>
                      <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{new Date(s.timestamp).toLocaleString()}</td>
                    </tr>
                  ))}
                  {sightings.length === 0 && (
                    <tr>
                      <td colSpan={6}>
                        <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
                          <p>No missing person sighting hits logged.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
