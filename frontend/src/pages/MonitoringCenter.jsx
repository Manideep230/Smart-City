import { useState, useEffect, useRef, useCallback } from 'react';
import { camerasAPI } from '../services/api';
import { connectSocket } from '../services/socket';
import { toast } from 'react-toastify';
import {
  HiOutlineVideoCamera, HiOutlineStop, HiOutlineVolumeUp,
  HiOutlinePlus, HiOutlineTrash, HiOutlineCog
} from 'react-icons/hi';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export default function MonitoringCenter() {
  const [activeTab, setActiveTab] = useState('live');

  // Tab 1: Live Feed Scanner States
  const [feedSource, setFeedSource] = useState('webcam'); // 'webcam' | 'rtsp'
  const [webcamActive, setWebcamActive] = useState(false);
  const [rtspActive, setRtspActive] = useState(false);
  const [processingFrame, setProcessingFrame] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [matchFound, setMatchFound] = useState(false);
  const [liveMatchInfo, setLiveMatchInfo] = useState(null);
  const [rtspFrameUrl, setRtspFrameUrl] = useState(null);

  // RTSP configuration form
  const [rtspUrl, setRtspUrl] = useState('');
  const [ipAddress, setIpAddress] = useState('');
  const [camUser, setCamUser] = useState('admin');
  const [camPass, setCamPass] = useState('');
  const [camPort, setCamPort] = useState('554');
  const [camChannel, setCamChannel] = useState('1');
  const [camSubtype, setCamSubtype] = useState('1');
  const [isCustomRtsp, setIsCustomRtsp] = useState(false);

  // Tab 2: Camera management States
  const [cameras, setCameras] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', location: '', feed_url: '0', lat: 0.0, lng: 0.0, zone_name: '' });

  // Refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const webcamIntervalRef = useRef(null);
  const isProcessingRef = useRef(false);

  // Build RTSP URL
  useEffect(() => {
    if (!isCustomRtsp && ipAddress) {
      const u = encodeURIComponent(camUser);
      const p = encodeURIComponent(camPass);
      setRtspUrl(`rtsp://${u}:${p}@${ipAddress}:${camPort}/cam/realmonitor?channel=${camChannel}&subtype=${camSubtype}`);
    }
  }, [ipAddress, camUser, camPass, camPort, camChannel, camSubtype, isCustomRtsp]);

  // Load cameras on mount & tab change
  useEffect(() => {
    loadCameras();
    const socket = connectSocket();

    socket.on('rtsp_frame', (data) => {
      if (activeTab === 'live') {
        setRtspFrameUrl(data.image);
        setFaceDetected(data.face_detected);
        setMatchFound(data.match_found);
        setLiveMatchInfo(data.match_info || null);
      }
    });

    return () => {
      socket.off('rtsp_frame');
    };
  }, [activeTab]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopWebcam();
      stopRtsp();
    };
  }, []);

  const loadCameras = () => {
    camerasAPI.getAll().then(({ data }) => setCameras(data)).catch(console.error);
  };

  const handleAddCamera = async (e) => {
    e.preventDefault();
    try {
      await camerasAPI.create({ ...form, lat: parseFloat(form.lat), lng: parseFloat(form.lng) });
      toast.success('Camera node registered successfully');
      setShowAdd(false);
      setForm({ name: '', location: '', feed_url: '0', lat: 0.0, lng: 0.0, zone_name: '' });
      loadCameras();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to add camera node');
    }
  };

  const toggleActiveCamera = async (cam) => {
    try {
      await camerasAPI.update(cam.id, { is_active: !cam.is_active });
      toast.success(cam.is_active ? 'Camera feed deactivated' : 'Camera feed activated');
      loadCameras();
    } catch {
      toast.error('Failed to toggle camera state');
    }
  };

  const handleDeleteCamera = async (id) => {
    if (!window.confirm('Are you sure you want to delete this camera node?')) return;
    try {
      await camerasAPI.delete(id);
      toast.success('Camera node deleted successfully');
      loadCameras();
    } catch {
      toast.error('Failed to delete camera node');
    }
  };

  // Draw overlay bounding box on canvas
  const drawOverlay = useCallback((bbox, isMatch, matchInfo) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!bbox) return;

    const [x, y, w, h] = bbox;
    let color = '#eab308'; // Amber
    if (isMatch && matchInfo) color = matchInfo.is_criminal ? '#ef4444' : '#f97316';

    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x - 1, y - 28, w + 2, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px monospace';
    ctx.textBaseline = 'middle';
    const label = isMatch && matchInfo
      ? `${matchInfo.is_criminal ? 'WANTED: ' : 'MISSING: '}${matchInfo.name} (${matchInfo.confidence_score?.toFixed(1)}%)`
      : 'SEARCHING MILVUS...';
    ctx.fillText(label, x + 5, y - 14);
  }, []);

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
        setWebcamActive(true);
        webcamIntervalRef.current = setInterval(captureFrame, 200); // 5 FPS
      }
    } catch (e) {
      toast.error('Unable to access webcam. Check browser permissions.');
    }
  };

  const stopWebcam = () => {
    clearInterval(webcamIntervalRef.current);
    webcamIntervalRef.current = null;
    isProcessingRef.current = false;
    if (videoRef.current?.srcObject) {
      videoRef.current.srcObject.getTracks().forEach(t => t.stop());
      videoRef.current.srcObject = null;
    }
    if (overlayCanvasRef.current) {
      overlayCanvasRef.current.getContext('2d').clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
    }
    setWebcamActive(false);
    setFaceDetected(false);
    setMatchFound(false);
    setLiveMatchInfo(null);
  };

  const captureFrame = () => {
    if (!videoRef.current || !canvasRef.current || isProcessingRef.current) return;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);

    isProcessingRef.current = true;
    setProcessingFrame(true);

    fetch(`${API_BASE}/api/cameras/process-frame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('cw_token')}` },
      body: JSON.stringify({ image: dataUrl })
    })
      .then(r => r.json())
      .then(data => {
        isProcessingRef.current = false;
        setProcessingFrame(false);
        drawOverlay(data.bbox, data.match_found, data.match_info);
        setFaceDetected(data.face_detected);
        setMatchFound(data.match_found);
        setLiveMatchInfo(data.match_info || null);
      })
      .catch(() => {
        isProcessingRef.current = false;
        setProcessingFrame(false);
      });
  };

  const startRtsp = async () => {
    if (!rtspUrl) {
      toast.error('Please configure RTSP endpoint credentials.');
      return;
    }
    try {
      const r = await fetch(`${API_BASE}/api/cameras/rtsp/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('cw_token')}` },
        body: JSON.stringify({ rtsp_url: rtspUrl, camera_id: 'rtsp_cam', camera_name: 'CP PLUS IP Cam' }),
      });
      if (r.ok) {
        setRtspActive(true);
        toast.success('RTSP stream background worker initialized');
      } else {
        const d = await r.json();
        toast.error(d.error || 'Failed to start stream analyzer worker');
      }
    } catch (_) {
      toast.error('Failed to communicate with control server');
    }
  };

  const stopRtsp = async () => {
    try {
      await fetch(`${API_BASE}/api/cameras/rtsp/stop`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('cw_token')}` }
      });
    } catch (_) {}
    setRtspActive(false);
    setRtspFrameUrl(null);
    setFaceDetected(false);
    setMatchFound(false);
    setLiveMatchInfo(null);
  };

  const isScanning = webcamActive || rtspActive;
  const statusColor = matchFound ? '#ef4444' : faceDetected ? '#f59e0b' : '#10b981';
  const statusGlowClass = matchFound ? 'glow-red' : faceDetected ? 'glow-amber' : isScanning ? 'glow-green' : '';
  const statusLabel = matchFound ? 'TARGET CRITICAL MATCH' : faceDetected ? 'TEMPLATE SCANNING...' : isScanning ? 'FEED ACTIVE & SECURED' : 'DISCONNECTED';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <style>{`
        .surveillance-container {
          display: grid;
          grid-template-columns: 1fr 340px;
          gap: 24px;
          align-items: start;
        }
        @keyframes pulse-glow-green {
          0% { box-shadow: 0 0 4px rgba(16, 185, 129, 0.3); }
          50% { box-shadow: 0 0 16px rgba(16, 185, 129, 0.7); }
          100% { box-shadow: 0 0 4px rgba(16, 185, 129, 0.3); }
        }
        @keyframes pulse-glow-amber {
          0% { box-shadow: 0 0 4px rgba(245, 158, 11, 0.3); }
          50% { box-shadow: 0 0 16px rgba(245, 158, 11, 0.7); }
          100% { box-shadow: 0 0 4px rgba(245, 158, 11, 0.3); }
        }
        @keyframes pulse-glow-red {
          0% { box-shadow: 0 0 8px rgba(239, 68, 68, 0.4); }
          50% { box-shadow: 0 0 24px rgba(239, 68, 68, 0.9); }
          100% { box-shadow: 0 0 8px rgba(239, 68, 68, 0.4); }
        }
        @keyframes scanner-laser-line {
          0% { top: 0%; opacity: 0.8; }
          50% { top: 100%; opacity: 0.8; }
          100% { top: 0%; opacity: 0.8; }
        }
        .glow-green { animation: pulse-glow-green 2s infinite ease-in-out; border-color: rgba(16, 185, 129, 0.5) !important; }
        .glow-amber { animation: pulse-glow-amber 2.5s infinite ease-in-out; border-color: rgba(245, 158, 11, 0.5) !important; }
        .glow-red { animation: pulse-glow-red 1.5s infinite ease-in-out; border-color: rgba(239, 68, 68, 0.7) !important; }
        
        .laser-line {
          position: absolute;
          left: 0; right: 0; height: 3px;
          background: linear-gradient(90deg, transparent, rgba(59, 130, 246, 0.8), transparent);
          box-shadow: 0 0 8px rgba(59, 130, 246, 0.6);
          animation: scanner-laser-line 3s infinite linear;
          pointer-events: none; z-index: 10;
        }
        .laser-line.scanning-match {
          background: linear-gradient(90deg, transparent, rgba(239, 68, 68, 0.9), transparent);
          box-shadow: 0 0 10px rgba(239, 68, 68, 0.7);
        }
        .feed-frame {
          position: relative;
          background: #09090e;
          border-radius: 12px;
          overflow: hidden;
          aspect-ratio: 4/3;
          border: 2px solid var(--border);
          transition: border-color 0.25s ease;
        }
        .feed-btn {
          flex: 1; padding: 12px 18px; border-radius: 8px;
          font-weight: 600; font-size: 13px; display: flex;
          align-items: center; justify-content: center; gap: 8px;
          border: 1px solid transparent; transition: all 0.2s ease;
        }
      `}</style>

      <div className="page-header">
        <h2>Surveillance Operations Center</h2>
        <p>Live biometric analytical video scanners and network node controllers</p>
      </div>

      {/* Tabs */}
      <div className="tabs-header" style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border)', paddingBottom: '1px' }}>
        <button
          className={`cloak-tab ${activeTab === 'live' ? 'active' : ''}`}
          onClick={() => setActiveTab('live')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineVideoCamera /> Analytical Live Scanner
        </button>
        <button
          className={`cloak-tab ${activeTab === 'manage' ? 'active' : ''}`}
          onClick={() => setActiveTab('manage')}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <HiOutlineCog /> Manage Camera Nodes
        </button>
      </div>

      {/* TAB 1: Analytical Live Scanner */}
      {activeTab === 'live' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Feed source selector pills */}
          <div style={{ display: 'inline-flex', alignSelf: 'flex-start', background: 'var(--bg-secondary)', padding: '4px', borderRadius: '10px', border: '1px solid var(--border)' }}>
            {['webcam', 'rtsp'].map(src => (
              <button
                key={src}
                onClick={() => { if (isScanning) return; setFeedSource(src); }}
                style={{
                  padding: '8px 20px', borderRadius: '8px', border: 'none',
                  cursor: isScanning ? 'not-allowed' : 'pointer',
                  fontWeight: 600, fontSize: '13px',
                  background: feedSource === src ? 'var(--accent)' : 'transparent',
                  color: feedSource === src ? '#ffffff' : 'var(--text-secondary)',
                  opacity: isScanning && feedSource !== src ? 0.35 : 1,
                  transition: 'all 0.2s',
                }}
              >
                {src === 'webcam' ? 'Control Room local webcam' : 'Connected IP / RTSP feeds'}
              </button>
            ))}
          </div>

          <div className="surveillance-container">
            <div>
              <div className={`feed-frame ${statusGlowClass}`}>
                {isScanning && <div className={`laser-line ${matchFound ? 'scanning-match' : ''}`} />}

                {feedSource === 'webcam' ? (
                  <>
                    <video ref={videoRef} width={640} height={480} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', display: webcamActive ? 'block' : 'none' }} />
                    <canvas ref={overlayCanvasRef} width={640} height={480} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5 }} />
                    <canvas ref={canvasRef} width={640} height={480} style={{ display: 'none' }} />
                    {!webcamActive && (
                      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                        <HiOutlineVideoCamera style={{ fontSize: '56px', marginBottom: 12, opacity: 0.35 }} />
                        <p style={{ fontSize: '14px', fontWeight: 500 }}>System Secure. Connect local node webcam.</p>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {rtspFrameUrl ? (
                      <img src={rtspFrameUrl} alt="RTSP Stream" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    ) : (
                      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                        <HiOutlineVideoCamera style={{ fontSize: '56px', marginBottom: 12, opacity: 0.35 }} />
                        <p style={{ fontSize: '14px', fontWeight: 500 }}>Enter camera endpoint configuration to start telemetry.</p>
                      </div>
                    )}
                  </>
                )}

                {isScanning && (
                  <div style={{ position: 'absolute', top: 14, left: 14, background: 'rgba(9, 9, 14, 0.85)', backdropFilter: 'blur(6px)', borderRadius: '6px', padding: '6px 12px', fontSize: '11px', fontWeight: 700, color: statusColor, letterSpacing: '1px', border: `1px solid ${statusColor}`, zIndex: 20 }}>
                    {statusLabel}
                  </div>
                )}
                {processingFrame && (
                  <div style={{ position: 'absolute', top: 14, right: 14, background: 'rgba(9, 9, 14, 0.75)', backdropFilter: 'blur(6px)', borderRadius: '6px', padding: '5px 10px', fontSize: '10px', color: '#94a3b8', letterSpacing: '0.5px', zIndex: 20 }}>
                    VECTOR SEARCH ACTIVE...
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
                {feedSource === 'webcam' ? (
                  !webcamActive
                    ? <button className="btn btn-primary feed-btn" onClick={startWebcam}><HiOutlineVideoCamera style={{ fontSize: 18 }} /> Connect Webcam</button>
                    : <button className="btn btn-danger feed-btn" onClick={stopWebcam}><HiOutlineStop style={{ fontSize: 18 }} /> Stop Webcam</button>
                ) : (
                  !rtspActive
                    ? <button className="btn btn-primary feed-btn" onClick={startRtsp}><HiOutlineVideoCamera style={{ fontSize: 18 }} /> Connect IP Camera</button>
                    : <button className="btn btn-danger feed-btn" onClick={stopRtsp}><HiOutlineStop style={{ fontSize: 18 }} /> Stop IP Stream</button>
                )}
              </div>
            </div>

            {/* Right configurations panel */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {feedSource === 'rtsp' && !rtspActive && (
                <div className="card" style={{ padding: '20px' }}>
                  <h4 style={{ fontSize: '14px', fontWeight: 700, marginTop: 0, marginBottom: 14 }}>RTSP Stream Settings</h4>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '12px', marginBottom: 14, cursor: 'pointer', color: 'var(--text-secondary)' }}>
                    <input type="checkbox" checked={isCustomRtsp} onChange={e => setIsCustomRtsp(e.target.checked)} />
                    Use direct RTSP URI
                  </label>
                  {isCustomRtsp ? (
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">RTSP Endpoint URL</label>
                      <input className="form-input" value={rtspUrl} onChange={e => setRtspUrl(e.target.value)} placeholder="rtsp://admin:pass@ip:port/..." />
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label">IP Address</label>
                        <input className="form-input" value={ipAddress} onChange={e => setIpAddress(e.target.value)} placeholder="e.g. 192.168.1.100" />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">User</label>
                          <input className="form-input" value={camUser} onChange={e => setCamUser(e.target.value)} />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">Password</label>
                          <input className="form-input" type="password" value={camPass} onChange={e => setCamPass(e.target.value)} />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">Port</label>
                          <input className="form-input" value={camPort} onChange={e => setCamPort(e.target.value)} />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">Channel</label>
                          <input className="form-input" value={camChannel} onChange={e => setCamChannel(e.target.value)} />
                        </div>
                      </div>
                      {rtspUrl && (
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px', fontSize: '9px', color: 'var(--text-muted)', wordBreak: 'break-all', fontFamily: 'monospace' }}>
                          {rtspUrl}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {isScanning && (
                <div className="card" style={{ padding: '20px' }}>
                  <h4 style={{ fontSize: '14px', fontWeight: 700, marginTop: 0, marginBottom: 12 }}>Detection Analytics</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '12px' }}>
                    <div style={{ display: 'flex', justify: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                      <span style={{ color: 'var(--text-muted)' }}>Status</span>
                      <span style={{ color: '#10b981', fontWeight: 700 }}>Telemetry secure</span>
                    </div>
                    <div style={{ display: 'flex', justify: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                      <span style={{ color: 'var(--text-muted)' }}>Face Spot</span>
                      <span style={{ color: faceDetected ? '#f59e0b' : 'var(--text-muted)', fontWeight: 700 }}>{faceDetected ? 'Active' : 'Negative'}</span>
                    </div>
                    {liveMatchInfo && (
                      <>
                        <div style={{ display: 'flex', justify: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Identity target</span>
                          <span style={{ color: liveMatchInfo.is_criminal ? '#ef4444' : '#f97316', fontWeight: 800 }}>{liveMatchInfo.name}</span>
                        </div>
                        <div style={{ display: 'flex', justify: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Accuracy confidence</span>
                          <span style={{ color: 'var(--text-primary)', fontWeight: 800 }}>{liveMatchInfo.confidence_score?.toFixed(1)}%</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Manage Camera Nodes */}
      {activeTab === 'manage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>Surveillance Camera Nodes ({cameras.length})</h3>
            <button className="btn btn-primary" onClick={() => setShowAdd(true)}><HiOutlinePlus /> Register Camera Node</button>
          </div>

          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Camera name</th>
                  <th>Location placement</th>
                  <th>Coordinates</th>
                  <th>Stream endpoint</th>
                  <th>Operational state</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {cameras.map(c => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{c.location}</td>
                    <td style={{ fontSize: '12px' }}>{c.lat?.toFixed(4)}, {c.lng?.toFixed(4)}</td>
                    <td><code style={{ background: 'var(--bg-secondary)', padding: '2px 8px', borderRadius: '4px', fontSize: '12px' }}>{c.feed_url}</code></td>
                    <td>
                      <span className={`badge ${c.is_active ? 'badge-active' : 'badge-inactive'}`}>
                        {c.is_active ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </td>
                    <td style={{ display: 'flex', gap: '8px' }}>
                      <button className={`btn btn-sm ${c.is_active ? 'btn-outline' : 'btn-success'}`} onClick={() => toggleActiveCamera(c)}>
                        {c.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDeleteCamera(c.id)}><HiOutlineTrash /></button>
                    </td>
                  </tr>
                ))}
                {cameras.length === 0 && (
                  <tr>
                    <td colSpan={6}>
                      <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
                        <p>No camera node terminals configured yet.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {showAdd && (
            <div className="modal-overlay" onClick={() => setShowAdd(false)}>
              <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '500px', width: '100%' }}>
                <h3 style={{ marginTop: 0 }}>Register New Camera Node</h3>
                <form onSubmit={handleAddCamera}>
                  <div className="form-group">
                    <label className="form-label">Node Label Name *</label>
                    <input className="form-input" value={form.name} onChange={e => setForm({...form, name: e.target.value})} placeholder="e.g. Main Entrance Gate" required />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Physical Location</label>
                    <input className="form-input" value={form.location} onChange={e => setForm({...form, location: e.target.value})} placeholder="e.g. Lobby Sector A" />
                  </div>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label className="form-label">Latitude</label>
                      <input className="form-input" type="number" step="any" value={form.lat} onChange={e => setForm({...form, lat: e.target.value})} />
                    </div>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label className="form-label">Longitude</label>
                      <input className="form-input" type="number" step="any" value={form.lng} onChange={e => setForm({...form, lng: e.target.value})} />
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Analytical Zone</label>
                    <input className="form-input" value={form.zone_name} onChange={e => setForm({...form, zone_name: e.target.value})} placeholder="e.g. Zone-1" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Feed source path *</label>
                    <input className="form-input" value={form.feed_url} onChange={e => setForm({...form, feed_url: e.target.value})} placeholder="0 for webcam, or RTSP URI" required />
                    <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>Use "0" for the default computer webcam interface, or paste RTSP feed URI.</p>
                  </div>
                  <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
                    <button type="button" className="btn btn-outline" onClick={() => setShowAdd(false)}>Cancel</button>
                    <button type="submit" className="btn btn-primary">Add Camera</button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
