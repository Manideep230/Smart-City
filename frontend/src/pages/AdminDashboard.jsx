import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { authAPI, adminAPI, settingsAPI, cloakAPI, camerasAPI } from '../services/api';
import { connectSocket } from '../services/socket';
import Navbar from '../components/Navbar';
import LiveMap from '../components/LiveMap';
import { toast } from 'react-toastify';
import {
  HiOutlineUsers, HiOutlineBell, HiOutlineShieldCheck, HiOutlineUserAdd,
  HiOutlineVolumeUp, HiOutlineShieldExclamation, HiOutlineMail,
  HiOutlineVideoCamera, HiOutlineStop, HiOutlineWifi
} from 'react-icons/hi';

const API_BASE = 'http://localhost:5000';

export default function AdminDashboard() {
  const [stats, setStats] = useState({ total: 0, escaped: 0, released: 0 });
  const [sightingStats, setSightingStats] = useState({ total: 0, today: 0 });
  const [users, setUsers] = useState([]);
  const [sightings, setSightings] = useState([]);
  const [settings, setSettings] = useState({ alert_radius_km: 5.0 });
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUser, setNewUser] = useState({ name: '', email: '', password: '', phone: '', role: 'policeman' });
  const [loading, setLoading] = useState(true);
  const [cloakStats, setCloakStats] = useState({ maintainers: 0, available: 0, occupied: 0, active_sessions: 0 });
  
  // Widget A (Live Webcam / RTSP Surveillance) States
  const [feedSource, setFeedSource] = useState('webcam'); // 'webcam' | 'rtsp'
  const [webcamActive, setWebcamActive] = useState(false);
  const [rtspActive, setRtspActive] = useState(false);
  const [processingFrame, setProcessingFrame] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [matchFound, setMatchFound] = useState(false);
  const [liveMatchInfo, setLiveMatchInfo] = useState(null);
  const [rtspFrameUrl, setRtspFrameUrl] = useState(null);
  const [rtspUrl, setRtspUrl] = useState('');

  // Lockout Alert Modal States
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [activeAlert, setActiveAlert] = useState(null);
  const [hasAudioPermissions, setHasAudioPermissions] = useState(false);

  // Refs for Live Biometrics
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const webcamIntervalRef = useRef(null);
  const isProcessingRef = useRef(false);
  const lastLocalAlertTimes = useRef({});
  const audioDevicesRef = useRef([]);
  const titleIntervalRef = useRef(null);

  const navigate = useNavigate();

  // Load stats and data
  const loadData = async () => {
    try {
      const res = await adminAPI.getDashboardData();
      const { criminal_stats, sighting_stats, users, sightings, settings } = res.data;
      
      setStats(criminal_stats);
      setSightingStats(sighting_stats);
      setUsers(users);
      setSightings(sightings);
      setSettings(settings);

      // Load cloak stats
      cloakAPI.getStats().then(cr => {
        const ls = cr.data?.lockers || {};
        const ss = cr.data?.sessions || {};
        setCloakStats({
          maintainers: users.filter(u => u.role === 'cloak_maintainer').length,
          available:   ls.available   || 0,
          occupied:    ls.occupied    || 0,
          active_sessions: ss.active  || 0,
        });
      }).catch(() => {});
    } catch (err) { 
      console.error(err); 
      toast.error('Failed to load dashboard statistics');
    } finally { 
      setLoading(false); 
    }
  };

  // Update Settings Radius
  const updateRadius = async (val) => {
    try {
      const newRadius = parseFloat(val);
      await settingsAPI.update({ alert_radius_km: newRadius });
      setSettings(prev => ({ ...prev, alert_radius_km: newRadius }));
      toast.success(`Alert radius updated to ${newRadius} km`);
    } catch (err) { toast.error('Failed to update radius'); }
  };

  const handleAddUser = async (e) => {
    e.preventDefault();
    try {
      await authAPI.register(newUser);
      toast.success('Policeman added successfully');
      setShowAddUser(false);
      setNewUser({ name: '', email: '', password: '', phone: '', role: 'policeman' });
      loadData();
    } catch (err) { toast.error(err.response?.data?.error || 'Failed to add user'); }
  };

  const toggleUser = async (id, isActive) => {
    try {
      await authAPI.updateUser(id, { is_active: !isActive });
      toast.success(isActive ? 'User deactivated' : 'User activated');
      loadData();
    } catch (err) { toast.error('Failed to update user status'); }
  };

  // Check & Request speaker permissions for all audio output sinks
  const checkAudioDevicesPermission = async () => {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const devList = await navigator.mediaDevices.enumerateDevices();
        const outputs = devList.filter(d => d.kind === 'audiooutput');
        audioDevicesRef.current = outputs;
        const hasLabels = outputs.some(d => d.label !== '');
        setHasAudioPermissions(hasLabels);
      }
    } catch (e) {
      console.warn("Could not check audio permission status:", e);
    }
  };

  const requestAudioPermission = async () => {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
        toast.success("Audio output devices unlocked!");
      }
    } catch (err) {
      toast.warning("Could not unlock outputs; default speaker active.");
    }
    await checkAudioDevicesPermission();
  };

  // Synthesize warning alarm sound and route to all output devices concurrently
  const playAlertSound = async () => {
    try {
      const devices = audioDevicesRef.current || [];
      const uniqueDevices = [];
      const seenIds = new Set();
      const seenLabels = new Set();

      devices.forEach(d => {
        const id = d.deviceId || "";
        const label = d.label || "";
        if (id === 'default' || id === 'communications') return;
        const lowerLabel = label.toLowerCase();
        if (lowerLabel.startsWith('default') || lowerLabel.startsWith('communications')) return;
        const baseLabel = label.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();

        if (id && !seenIds.has(id) && baseLabel && !seenLabels.has(baseLabel)) {
          seenIds.add(id);
          seenLabels.add(baseLabel);
          uniqueDevices.push(d);
        }
      });

      if (uniqueDevices.length === 0) {
        uniqueDevices.push({ deviceId: "", label: "Default Device" });
      }

      uniqueDevices.forEach(async (device) => {
        let ctx = null;
        try {
          ctx = new (window.AudioContext || window.webkitAudioContext)();
          if (device.deviceId && typeof ctx.setSinkId === 'function') {
            await ctx.setSinkId(device.deviceId);
          }
          if (ctx.state === 'suspended') {
            await ctx.resume();
          }

          const playBeep = (startTime, duration, freqStart, freqEnd) => {
            if (!ctx) return;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(freqStart, startTime);
            osc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + duration);
            gain.gain.setValueAtTime(0.35, startTime);
            gain.gain.linearRampToValueAtTime(0.01, startTime + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(startTime);
            osc.stop(startTime + duration);
          };

          const now = ctx.currentTime;          // Loop siren sweep pattern for exactly 5 seconds (7 cycles)
          for (let i = 0; i < 7; i++) {
            const start = now + (i * 0.7);
            playBeep(start, 0.35, 950, 1200);
            playBeep(start + 0.38, 0.32, 1200, 950);
          }

          const currentCtx = ctx;
          setTimeout(() => {
            try { currentCtx.close(); } catch (e) {}
          }, 5000);
        } catch (err) {
          console.error(`Error playing warning sound on device [${device.label}]:`, err);
          if (ctx) {
            try { ctx.close(); } catch (_) {}
          }
        }
      });
    } catch (e) {
      console.error("Audio Alarm failed:", e);
    }
  };

  // Blinking Document Tab Title
  const startTitleBlink = (name) => {
    if (titleIntervalRef.current) clearInterval(titleIntervalRef.current);
    let state = true;
    titleIntervalRef.current = setInterval(() => {
      document.title = state ? `🚨🚨 HIT: ${name} 🚨🚨` : "Smart City Alert";
      state = !state;
    }, 600);
  };

  const stopTitleBlink = () => {
    if (titleIntervalRef.current) {
      clearInterval(titleIntervalRef.current);
      titleIntervalRef.current = null;
    }
    document.title = "Smart City";
  };

  // Alert Trigger Handler matching Missing Person folder logic
  const triggerAlert = useCallback((matchInfo) => {
    const now = Date.now();
    const id = matchInfo.person_id || matchInfo.criminal_id;
    const lastAlertTime = lastLocalAlertTimes.current[id] || 0;
    const cooldownPeriod = 15000; // 15 seconds (5s alert + 10s wait)

    const isDifferentPerson = !activeAlert || (activeAlert.person_id || activeAlert.criminal_id) !== id;
    const timeElapsed = now - lastAlertTime;

    if (isDifferentPerson || (timeElapsed > cooldownPeriod)) {
      lastLocalAlertTimes.current[id] = now;
      setActiveAlert(matchInfo);
      setShowAlertModal(true);
      playAlertSound();
      startTitleBlink(matchInfo.name);

      // Auto close the alert modal after 5 seconds
      setTimeout(() => {
        setShowAlertModal(false);
        stopTitleBlink();
      }, 5000);
    }
  }, [activeAlert]);

  // Webcam stream draw overlay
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

  // Local Webcam handlers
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
      toast.error('Unable to access webcam. Check permissions.');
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
        if (data.match_found && data.match_info) {
          triggerAlert(data.match_info);
        }
      })
      .catch(() => {
        isProcessingRef.current = false;
        setProcessingFrame(false);
      });
  };

  // RTSP Connect
  const startRtsp = async () => {
    if (!rtspUrl) {
      toast.error('Configure IP camera settings first.');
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
        toast.success('RTSP stream background analyzer active');
      } else {
        const d = await r.json();
        toast.error(d.error || 'Failed to start stream background worker');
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

  // Initialize data & sockets
  useEffect(() => {
    loadData();
    checkAudioDevicesPermission();

    const socket = connectSocket();
    
    // Sighting trigger
    socket.on('new_sighting', (data) => {
      setSightings(prev => [{
        id: data.sighting_id,
        criminal_name: data.criminal_name,
        criminal_crimes: data.criminal_crimes,
        criminal_status: data.criminal_status,
        criminal_photo: data.criminal_photo,
        location: data.location,
        timestamp: data.timestamp,
        snapshot_image: data.snapshot,
        camera_name: '',
        isLive: true
      }, ...prev].slice(0, 100));
      setSightingStats(prev => ({ ...prev, today: prev.today + 1, total: prev.total + 1 }));
      toast.error(`🚨 ${data.criminal_name} spotted at ${data.location}!`, { autoClose: 10000 });
    });

    // RTSP frames
    socket.on('rtsp_frame', (data) => {
      setRtspFrameUrl(data.image);
      setFaceDetected(data.face_detected);
      setMatchFound(data.match_found);
      setLiveMatchInfo(data.match_info || null);
      if (data.match_found && data.match_info) {
        triggerAlert(data.match_info);
      }
    });

    return () => {
      socket.off('new_sighting');
      socket.off('rtsp_frame');
      stopTitleBlink();
    };
  }, [triggerAlert]);

  // Clean webcam on unmount
  useEffect(() => {
    return () => {
      stopWebcam();
      stopRtsp();
      stopTitleBlink();
    };
  }, []);

  const isActive = webcamActive || rtspActive;
  const statusColor = matchFound ? '#ef4444' : faceDetected ? '#f59e0b' : '#10b981';
  const statusGlowClass = matchFound ? 'glow-red' : faceDetected ? 'glow-amber' : isActive ? 'glow-green' : '';
  const statusLabel = matchFound ? 'CRITICAL MATCH FOUND' : faceDetected ? 'MATCHING TARGET...' : isActive ? 'SYSTEM SECURED & ONLINE' : 'ANALYZER OFFLINE';

  const statCards = [
    { icon: <HiOutlineUsers />, value: stats.total, label: 'Total Criminals', color: 'var(--accent)', bg: 'var(--accent-glow)' },
    { icon: <HiOutlineBell />, value: stats.total_missing || 0, label: 'Total Missing', color: 'var(--warning)', bg: 'var(--warning-glow)' },
    { icon: <HiOutlineShieldCheck />, value: users.filter(u => u.role === 'policeman').length, label: 'Policemen', color: 'var(--success)', bg: 'var(--success-glow)' },
    { icon: '🗄️', value: cloakStats.occupied, label: 'Occupied Lockers', color: '#7c3aed', bg: 'rgba(124,58,237,0.1)' }
  ];

  return (
    <div className="app-layout">
      {/* Embedded CSS for Bento Grid layout & CSS laser scanner animation */}
      <style>{`
        .bento-grid-dashboard {
          display: grid;
          grid-template-columns: repeat(12, 1fr);
          gap: 20px;
          margin-bottom: 24px;
        }
        @keyframes pulse-glow-green {
          0% { box-shadow: 0 0 4px rgba(16, 185, 129, 0.3); }
          50% { box-shadow: 0 0 14px rgba(16, 185, 129, 0.6); }
          100% { box-shadow: 0 0 4px rgba(16, 185, 129, 0.3); }
        }
        @keyframes pulse-glow-amber {
          0% { box-shadow: 0 0 4px rgba(245, 158, 11, 0.3); }
          50% { box-shadow: 0 0 14px rgba(245, 158, 11, 0.6); }
          100% { box-shadow: 0 0 4px rgba(245, 158, 11, 0.3); }
        }
        @keyframes pulse-glow-red {
          0% { box-shadow: 0 0 8px rgba(239, 68, 68, 0.4); }
          50% { box-shadow: 0 0 20px rgba(239, 68, 68, 0.8); }
          100% { box-shadow: 0 0 8px rgba(239, 68, 68, 0.4); }
        }
        @keyframes laser-sweep-line {
          0% { top: 0%; opacity: 0.8; }
          50% { top: 100%; opacity: 0.8; }
          100% { top: 0%; opacity: 0.8; }
        }
        .glow-green { animation: pulse-glow-green 2s infinite ease-in-out; border-color: rgba(16, 185, 129, 0.5) !important; }
        .glow-amber { animation: pulse-glow-amber 2.5s infinite ease-in-out; border-color: rgba(245, 158, 11, 0.5) !important; }
        .glow-red { animation: pulse-glow-red 1.5s infinite ease-in-out; border-color: rgba(239, 68, 68, 0.7) !important; }
        
        .bento-laser {
          position: absolute;
          left: 0;
          right: 0;
          height: 3px;
          background: linear-gradient(90deg, transparent, rgba(59, 130, 246, 0.8), transparent);
          box-shadow: 0 0 8px rgba(59, 130, 246, 0.6);
          animation: laser-sweep-line 3s infinite linear;
          pointer-events: none;
          z-index: 10;
        }
        .bento-laser.match-alert {
          background: linear-gradient(90deg, transparent, rgba(239, 68, 68, 0.9), transparent);
          box-shadow: 0 0 10px rgba(239, 68, 68, 0.7);
        }
        
        .bento-panel {
          background: var(--bg-card);
          border: 1px solid var(--border);
          border-radius: 12px;
          padding: 20px;
          box-shadow: var(--shadow-sm);
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .bento-panel:hover {
          border-color: var(--border-focus);
          box-shadow: var(--shadow-md);
        }
        .bento-feed-frame {
          position: relative;
          background: #09090e;
          border-radius: 8px;
          overflow: hidden;
          aspect-ratio: 4/3;
          border: 1px solid var(--border);
        }
      `}</style>

      <Navbar />
      <main className="main-content">
        <div className="page-header">
          <h2>Surveillance Command Center</h2>
          <p>Tactical dashboard consolidating CCTV streams, geospatial mappings, biometrics, and locker operations</p>
        </div>

        {/* Top welcome & quick metrics row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 20, alignItems: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
            System state: <strong style={{ color: '#10b981' }}>🟢 SECURED & ACTIVE</strong> | Milvus database connected.
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            {statCards.map((s, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 12px', fontSize: '12px' }}>
                <span style={{ fontSize: 14 }}>{s.icon}</span>
                <span style={{ color: 'var(--text-muted)' }}>{s.label}:</span>
                <strong style={{ color: s.color }}>{s.value}</strong>
              </div>
            ))}
          </div>
        </div>

        {/* ─── ROW 1 BENTO GRID (Surveillance & Live Map) ─── */}
        <div className="bento-grid-dashboard">
          {/* Widget A: Live Biometric Surveillance Feed (7 Columns) */}
          <div className="bento-panel" style={{ gridColumn: 'span 7' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: '15px' }}>📹 Real-time Surveillance Scanner</h3>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-outline btn-sm" style={{ padding: '3px 8px', fontSize: '11px' }} onClick={() => setFeedSource('webcam')}>Webcam</button>
                <button className="btn btn-outline btn-sm" style={{ padding: '3px 8px', fontSize: '11px' }} onClick={() => setFeedSource('rtsp')}>IP Cam</button>
              </div>
            </div>

            <div className={`bento-feed-frame ${statusGlowClass}`}>
              {isActive && <div className={`bento-laser ${matchFound ? 'match-alert' : ''}`} />}
              {feedSource === 'webcam' ? (
                <>
                  <video ref={videoRef} width={640} height={480} muted playsInline
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: webcamActive ? 'block' : 'none' }} />
                  <canvas ref={overlayCanvasRef} width={640} height={480}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5 }} />
                  <canvas ref={canvasRef} width={640} height={480} style={{ display: 'none' }} />
                  {!webcamActive && (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                      <HiOutlineVideoCamera style={{ fontSize: '48px', marginBottom: 8, opacity: 0.3 }} />
                      <p style={{ fontSize: '12px' }}>Initialize Webcam Node below</p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {rtspFrameUrl ? (
                    <img src={rtspFrameUrl} alt="RTSP Feed" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  ) : (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                      <HiOutlineVideoCamera style={{ fontSize: '48px', marginBottom: 8, opacity: 0.3 }} />
                      <p style={{ fontSize: '12px' }}>Configure IP Stream below (RTSP Mode)</p>
                    </div>
                  )}
                </>
              )}

              {/* Status overlays */}
              {isActive && (
                <div style={{ position: 'absolute', top: 10, left: 10, background: 'rgba(0,0,0,0.8)', borderRadius: 4, padding: '3px 8px', fontSize: '10px', fontWeight: 700, color: statusColor, border: `1px solid ${statusColor}`, zIndex: 20 }}>
                  {statusLabel}
                </div>
              )}
            </div>

            {/* Quick Actions */}
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              {feedSource === 'webcam' ? (
                !webcamActive
                  ? <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={startWebcam}>Start Webcam Node</button>
                  : <button className="btn btn-danger btn-sm" style={{ flex: 1 }} onClick={stopWebcam}>Stop Webcam Node</button>
              ) : (
                <div style={{ display: 'flex', gap: 6, width: '100%' }}>
                  <input className="form-input" style={{ padding: '6px 10px', fontSize: '12px', margin: 0, flex: 1 }} placeholder="RTSP URL (rtsp://user:pass@ip:554/...)" value={rtspUrl} onChange={e => setRtspUrl(e.target.value)} />
                  {!rtspActive
                    ? <button className="btn btn-primary btn-sm" onClick={startRtsp}>Connect</button>
                    : <button className="btn btn-danger btn-sm" onClick={stopRtsp}>Disconnect</button>}
                </div>
              )}
            </div>
          </div>

          {/* Widget B: Geospatial Operational Map (5 Columns) */}
          <div className="bento-panel" style={{ gridColumn: 'span 5', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: '15px' }}>🗺️ Live Operational Map</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--bg-input)', padding: '3px 8px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Radius:</span>
                <input 
                  type="number" 
                  value={settings.alert_radius_km} 
                  onChange={(e) => setSettings({ ...settings, alert_radius_km: e.target.value })}
                  onBlur={(e) => updateRadius(e.target.value)}
                  style={{ width: '40px', background: 'transparent', border: 'none', color: 'var(--text-primary)', fontWeight: 'bold', outline: 'none', fontSize: '11px' }}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>km</span>
              </div>
            </div>
            <div style={{ flex: 1, minHeight: '300px', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border)' }}>
              <LiveMap />
            </div>
          </div>
        </div>

        {/* ─── ROW 2 BENTO GRID (Sightings, Cloakroom, Policemen) ─── */}
        <div className="bento-grid-dashboard">
          {/* Widget C: Milvus Biometric Sighting Log (4 Columns) */}
          <div className="bento-panel" style={{ gridColumn: 'span 4' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: '15px' }}>🚨 Biometric Match Stream</h3>
              <button className="btn btn-outline btn-sm" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={loadData}>↻ Refresh</button>
            </div>

            {sightings.length === 0 ? (
              <div style={{ padding: '30px 0', textSelf: 'center', color: 'var(--text-muted)', fontSize: '12px', textAlign: 'center' }}>
                No active sightings recorded.
              </div>
            ) : (
              <div style={{ maxHeight: '360px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {sightings.map((a, i) => (
                  <div key={a.id || i} style={{
                    display: 'flex', gap: 10, padding: 10, background: 'var(--bg-primary)',
                    borderRadius: 8, borderLeft: `3px solid ${a.isLive ? 'var(--danger)' : 'var(--accent)'}`,
                    fontSize: '12px'
                  }}>
                    <img 
                      src={`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/criminals/${a.criminal_id}/image`} 
                      alt="" 
                      style={{ width: '42px', height: '56px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--border)' }}
                      onError={(e) => { e.target.src = 'https://via.placeholder.com/60?text=👤'; }}
                    />
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                      <strong style={{ fontSize: '13px', display: 'block', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{a.criminal_name || 'Unknown Target'}</strong>
                      <div style={{ color: 'var(--text-secondary)', marginTop: '2px' }}>📍 {a.location || 'Unknown Node'}</div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '10px', marginTop: '2px' }}>{new Date(a.timestamp).toLocaleTimeString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Widget D: Cloakroom Status (4 Columns) */}
          <div className="bento-panel" style={{ gridColumn: 'span 4', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: '15px' }}>🗄️ Smart Cloakroom Capacity</h3>
              <button className="btn btn-outline btn-sm" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={() => navigate('/admin/cloak-room')}>Manage</button>
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, flex: 1 }}>
              {[
                { label: 'Occupied', value: cloakStats.occupied, color: 'var(--accent)', icon: '🔵' },
                { label: 'Available', value: cloakStats.available, color: 'var(--success)', icon: '🟢' },
                { label: 'Active Sessions', value: cloakStats.active_sessions, color: 'var(--warning)', icon: '📋' },
                { label: 'Maintainers', value: cloakStats.maintainers, color: '#7c3aed', icon: '👤' }
              ].map(item => (
                <div key={item.label} style={{ background: 'var(--bg-primary)', padding: '12px', borderRadius: 8, display: 'flex', flexDirection: 'column', justifyContent: 'center', border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: '18px', marginBottom: 2 }}>{item.icon}</span>
                  <span style={{ fontSize: '20px', fontWeight: 800, color: item.color }}>{item.value}</span>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, marginTop: 2 }}>{item.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Widget E: Manage Policemen Force (4 Columns) */}
          <div className="bento-panel" style={{ gridColumn: 'span 4' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: '15px' }}>👮 Patrol Officers</h3>
              <button className="btn btn-primary btn-sm" style={{ padding: '3px 8px', fontSize: '10px' }} onClick={() => setShowAddUser(true)}>Add</button>
            </div>

            <div style={{ maxHeight: '360px', overflowY: 'auto' }}>
              <table className="data-table" style={{ fontSize: '11px' }}>
                <thead><tr><th>Name</th><th>Email</th><th>Action</th></tr></thead>
                <tbody>
                  {users.filter(u => u.role === 'policeman').map(u => (
                    <tr key={u.id || u._id}>
                      <td style={{ fontWeight: 600 }}>{u.name}</td>
                      <td style={{ color: 'var(--text-muted)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '80px' }}>{u.email}</td>
                      <td>
                        <button className={`btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-success'}`} style={{ padding: '2px 6px', fontSize: '9px' }} onClick={() => toggleUser(u.id, u.is_active)}>
                          {u.is_active ? 'Off' : 'On'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {users.filter(u => u.role === 'policeman').length === 0 && (
                    <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>No officer records.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Add Policeman Modal */}
        {showAddUser && (
          <div className="modal-overlay" onClick={() => setShowAddUser(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <h3>Add New Policeman</h3>
              <form onSubmit={handleAddUser}>
                <div className="form-group"><label className="form-label">Full Name</label><input className="form-input" value={newUser.name} onChange={e => setNewUser({...newUser, name: e.target.value})} required /></div>
                <div className="form-group"><label className="form-label">Email</label><input className="form-input" type="email" value={newUser.email} onChange={e => setNewUser({...newUser, email: e.target.value})} required /></div>
                <div className="form-group"><label className="form-label">Password</label><input className="form-input" type="password" value={newUser.password} onChange={e => setNewUser({...newUser, password: e.target.value})} required /></div>
                <div className="form-group"><label className="form-label">Phone</label><input className="form-input" value={newUser.phone} onChange={e => setNewUser({...newUser, phone: e.target.value})} /></div>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-outline" onClick={() => setShowAddUser(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary">Add Policeman</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* 🚨🚨 RED ALERT MODAL (Lockout Alert Panel) 🚨🚨 */}
        {showAlertModal && activeAlert && (
          <div style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(4, 4, 8, 0.95)',
            backdropFilter: 'blur(10px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}>
            <div style={{
              background: '#130407',
              border: '2px solid #ef4444',
              borderRadius: '16px',
              maxWidth: '560px',
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 0 60px rgba(239, 68, 68, 0.75)',
              display: 'flex',
              flexDirection: 'column'
            }}>
              {/* Header */}
              <div style={{
                background: activeAlert.is_criminal ? '#dc2626' : '#d97706',
                padding: '16px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                color: '#ffffff',
                boxShadow: '0 2px 10px rgba(0, 0, 0, 0.4)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <HiOutlineShieldExclamation style={{ fontSize: '22px' }} />
                  <span style={{ fontWeight: 900, fontSize: '13px', letterSpacing: '2px', textTransform: 'uppercase' }}>
                    {activeAlert.is_criminal ? 'WANTED CRIMINAL SPOTTED' : 'MISSING PERSON SPOTTED'}
                  </span>
                </div>
                <button 
                  onClick={() => { setShowAlertModal(false); stopTitleBlink(); }}
                  style={{ background: 'rgba(0,0,0,0.25)', border: 'none', color: '#fff', borderRadius: '50%', width: 26, height: 26, cursor: 'pointer', fontWeight: 'bold' }}
                >
                  ✕
                </button>
              </div>

              {/* Body */}
              <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{ display: 'flex', gap: '24px', flexDirection: 'row' }}>
                  {/* Photo compare */}
                  <div style={{ flexShrink: 0 }}>
                    <div style={{ position: 'relative', width: '136px', height: '180px', background: '#1c070a', borderRadius: '10px', overflow: 'hidden', border: '2px solid #ef4444' }}>
                      {activeAlert.main_photo ? (
                        <img 
                          src={`data:image/jpeg;base64,${activeAlert.main_photo}`} 
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                          alt={activeAlert.name}
                        />
                      ) : (
                        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '50px' }}>👤</div>
                      )}
                      <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(220, 38, 38, 0.95)', color: '#fff', fontSize: '9px', fontWeight: 900, textAlign: 'center', padding: '5px 0', letterSpacing: '1px' }}>
                        DATABASE PROFILE
                      </div>
                    </div>
                  </div>

                  {/* Info details */}
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div>
                      <span style={{ fontSize: '10px', color: '#ef4444', fontWeight: 800, letterSpacing: '1.5px', textTransform: 'uppercase' }}>Alert Classification</span>
                      <h3 style={{ margin: '2px 0', fontSize: '24px', fontWeight: 900, color: '#fff' }}>{activeAlert.name}</h3>
                      <p style={{ margin: 0, fontSize: '12px', color: '#94a3b8' }}>
                        Biometric ID: <strong style={{ color: '#3b82f6', fontFamily: 'monospace' }}>{activeAlert.person_id || activeAlert.criminal_id}</strong>
                      </p>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', borderTop: '1px solid #3a0d13', borderBottom: '1px solid #3a0d13', padding: '12px 0', fontSize: '12px' }}>
                      <div>
                        <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase' }}>Age / Gender</span>
                        <strong style={{ color: '#f1f5f9' }}>{activeAlert.age || 'N/A'} / {activeAlert.gender || 'N/A'}</strong>
                      </div>
                      <div>
                        <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase' }}>Confidence</span>
                        <strong style={{ color: '#ef4444', fontSize: '15px' }}>{activeAlert.confidence_score?.toFixed(2)}%</strong>
                      </div>

                      {activeAlert.is_criminal ? (
                        <>
                          <div style={{ gridColumn: 'span 2' }}>
                            <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase' }}>Crimes Listed</span>
                            <strong style={{ color: '#fca5a5' }}>{activeAlert.crime_committed || 'N/A'}</strong>
                          </div>
                          <div>
                            <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase' }}>Wanted Status</span>
                            <span style={{ display: 'inline-block', marginTop: '2px', background: '#3b080f', color: '#f87171', fontSize: '9px', fontWeight: 800, padding: '2px 8px', borderRadius: '4px', border: '1px solid #7f1d1d' }}>
                              {activeAlert.status?.toUpperCase() || 'WANTED'}
                            </span>
                          </div>
                        </>
                      ) : (
                        <div style={{ gridColumn: 'span 2' }}>
                          <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase' }}>Active Input Source</span>
                          <strong style={{ color: '#f1f5f9' }}>Control Room Local Webcam</strong>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Status Bar */}
                <div style={{ background: 'rgba(16, 185, 129, 0.06)', border: '1px solid rgba(16, 185, 129, 0.2)', borderRadius: '8px', padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#34d399' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <HiOutlineMail style={{ fontSize: '16px' }} />
                    <span>SIMULATED EMAIL DISPATCHED TO DUTY OFFICER</span>
                  </div>
                  <strong style={{ background: '#064e3b', padding: '2px 6px', borderRadius: '4px', fontSize: '9px' }}>SENT</strong>
                </div>

                {/* Alarm Notice */}
                <div style={{ background: 'rgba(59, 130, 246, 0.06)', border: '1px solid rgba(59, 130, 246, 0.18)', borderRadius: '8px', padding: '12px 16px', fontSize: '10px', lineHeight: '1.4', color: '#93c5fd' }}>
                  <strong style={{ display: 'block', color: '#60a5fa', marginBottom: '3px' }}>🔊 BYPASS DND BROADCAST IN PROGRESS</strong>
                  Alarm signal is routed to all speakers. Flashing tab title provides persistent visual alert.
                </div>
              </div>

              {/* Footer */}
              <div style={{ background: '#1d060a', borderTop: '1px solid #3a0d13', padding: '14px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '10px', color: '#fca5a5', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase' }}>Acknowledgement Required</span>
                <button 
                  onClick={() => { setShowAlertModal(false); stopTitleBlink(); }}
                  style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: '6px', padding: '10px 20px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', textTransform: 'uppercase', letterSpacing: '0.5px' }}
                >
                  Acknowledge Match Hit
                </button>
              </div>

            </div>
          </div>
        )}
      </main>
    </div>
  );
}
