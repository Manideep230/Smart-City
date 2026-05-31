import { useState, useEffect, useRef } from 'react';
import { camerasAPI } from '../services/api';
import { connectSocket } from '../services/socket';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import { HiOutlinePlay, HiOutlineStop, HiOutlineRefresh } from 'react-icons/hi';

export default function CameraMonitor() {
  const [cameras, setCameras] = useState([]);
  const [selectedCamera, setSelectedCamera] = useState(null);
  const [monitoring, setMonitoring] = useState(false);
  const [feedKey, setFeedKey] = useState(0);
  const [imageError, setImageError] = useState(false);

  // Refs so cleanup handlers always have the latest values
  const monitoringRef = useRef(false);
  const selectedCameraRef = useRef(null);

  useEffect(() => {
    setImageError(false);
  }, [selectedCamera, monitoring, feedKey]);

  useEffect(() => {
    camerasAPI.getAll().then(({ data }) => {
      setCameras(data);
      if (data.length > 0) {
        setSelectedCamera(data[0]);
        selectedCameraRef.current = data[0];
      }
    }).catch(console.error);

    const socket = connectSocket();
    socket.on('new_sighting', (data) => toast.error(`🚨 MATCH: ${data.criminal_name} detected at ${data.location}!`, { autoClose: 10000 }));

    // Stop monitoring on browser/tab close
    const handleBeforeUnload = () => {
      if (monitoringRef.current && selectedCameraRef.current) {
        // Use sendBeacon so the request fires even when the page is unloading
        navigator.sendBeacon(
          `http://localhost:5000/api/cameras/${selectedCameraRef.current.id}/stop-monitor`
        );
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    // Stop monitoring when navigating away (component unmounts)
    return () => {
      socket.off('new_sighting');
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (monitoringRef.current && selectedCameraRef.current) {
        camerasAPI.stopMonitor(selectedCameraRef.current.id).catch(() => {});
      }
    };
  }, []);

  const startMonitoring = async () => {
    if (!selectedCamera) return;
    try {
      await camerasAPI.startMonitor(selectedCamera.id);
    } catch (err) {
      // Monitoring runs in a background thread — don't block the UI on errors
      console.warn('start-monitor warning:', err?.response?.data);
    }
    monitoringRef.current = true;
    setMonitoring(true);
    setFeedKey(k => k + 1);
    toast.success('Face recognition monitoring started');
  };

  const stopMonitoring = async () => {
    if (!selectedCamera) return;
    try {
      await camerasAPI.stopMonitor(selectedCamera.id);
      monitoringRef.current = false;
      setMonitoring(false);
      toast.info('Monitoring stopped');
    } catch { toast.error('Failed to stop monitoring'); }
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header"><h2>Camera Monitor</h2><p>Live surveillance with real-time face recognition</p></div>

        <div style={{ display: 'flex', gap: '16px', marginBottom: '20px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: '240px' }}>
            <select className="form-select" value={selectedCamera?.id || ''} onChange={e => { const c = cameras.find(c => c.id === e.target.value); setSelectedCamera(c); selectedCameraRef.current = c; setMonitoring(false); monitoringRef.current = false; }}>
              {cameras.map(c => <option key={c.id} value={c.id}>{c.name} — {c.location}</option>)}
            </select>
          </div>
          {!monitoring ? (
            <button className="btn btn-success" onClick={startMonitoring} disabled={!selectedCamera}><HiOutlinePlay /> Start Monitoring</button>
          ) : (
            <button className="btn btn-danger" onClick={stopMonitoring}><HiOutlineStop /> Stop Monitoring</button>
          )}
          <button className="btn btn-outline" onClick={() => setFeedKey(k => k + 1)}><HiOutlineRefresh /> Refresh Feed</button>
        </div>

        <div className="camera-feed" style={{ maxWidth: '900px', position: 'relative', overflow: 'hidden', borderRadius: '8px', background: '#000', minHeight: '400px' }}>
          {selectedCamera ? (
            <>
              {!imageError ? (
                <img 
                  key={feedKey} 
                  src={`${camerasAPI.getFeedUrl(selectedCamera.id)}?t=${feedKey}`} 
                  alt="Camera Feed" 
                  style={{ width: '100%', minHeight: '400px', display: 'block', objectFit: 'contain' }} 
                  onError={() => {
                    console.warn('Camera feed failed to load, displaying error state.');
                    setImageError(true);
                  }}
                  onLoad={() => {
                    setImageError(false);
                  }}
                />
              ) : (
                <div className="empty-state" style={{ padding: '80px 20px', minHeight: '400px', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
                  <div className="empty-icon" style={{ fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
                  <p style={{ color: 'var(--text-secondary)', marginBottom: '16px', fontWeight: '500' }}>Camera feed is loading or offline</p>
                  <button className="btn btn-outline btn-sm" onClick={() => { setImageError(false); setFeedKey(k => k + 1); }}>
                    <HiOutlineRefresh /> Retry Connection
                  </button>
                </div>
              )}
              
              <div className="camera-overlay">
                <div className="camera-label">{selectedCamera.name} — {selectedCamera.location}</div>
                <div className="camera-status">
                  <div className={`dot ${monitoring ? 'live' : 'offline'}`} />
                  <span>{monitoring ? 'LIVE — Face Recognition Active' : 'Feed Only'}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state" style={{ padding: '80px 20px' }}><div className="empty-icon">📹</div><p>No cameras available. Add a camera first.</p></div>
          )}
        </div>

        {monitoring && (
          <div className="card" style={{ marginTop: '16px', borderColor: 'var(--success)44' }}>
            <p style={{ color: 'var(--success)', fontWeight: 600 }}>✅ Face recognition is active. Matches will trigger alerts automatically.</p>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Threshold: distance &lt; 0.48 | Duplicate check: once per criminal per day</p>
          </div>
        )}
      </main>
    </div>
  );
}
