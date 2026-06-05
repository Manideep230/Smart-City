import { useState, useEffect, useRef, useCallback } from 'react';
import { camerasAPI } from '../services/api';
import { connectSocket } from '../services/socket';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import {
  HiOutlineVideoCamera, HiOutlineStop, HiOutlineVolumeUp,
  HiOutlineShieldExclamation, HiOutlineMail, HiOutlineEye
} from 'react-icons/hi';

const API_BASE = 'http://localhost:5000';

export default function CameraMonitor() {
  const [cameras, setCameras] = useState([]);
  const [feedSource, setFeedSource] = useState('webcam'); // 'webcam' | 'rtsp'
  const [webcamActive, setWebcamActive] = useState(false);
  const [rtspActive, setRtspActive] = useState(false);
  const [processingFrame, setProcessingFrame] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [matchFound, setMatchFound] = useState(false);
  const [liveMatchInfo, setLiveMatchInfo] = useState(null);
  const [rtspFrameUrl, setRtspFrameUrl] = useState(null);

  // Red Alert Modal States
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [activeAlert, setActiveAlert] = useState(null);
  const [hasAudioPermissions, setHasAudioPermissions] = useState(false);

  // RTSP form
  const [rtspUrl, setRtspUrl] = useState('');
  const [ipAddress, setIpAddress] = useState('');
  const [camUser, setCamUser] = useState('admin');
  const [camPass, setCamPass] = useState('');
  const [camPort, setCamPort] = useState('554');
  const [camChannel, setCamChannel] = useState('1');
  const [camSubtype, setCamSubtype] = useState('1');
  const [isCustomRtsp, setIsCustomRtsp] = useState(false);

  // Refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const webcamIntervalRef = useRef(null);
  const isProcessingRef = useRef(false);
  const lastLocalAlertTimes = useRef({});
  const audioDevicesRef = useRef([]);
  const titleIntervalRef = useRef(null);

  // Build RTSP URL from parameters
  useEffect(() => {
    if (!isCustomRtsp && ipAddress) {
      const u = encodeURIComponent(camUser);
      const p = encodeURIComponent(camPass);
      setRtspUrl(`rtsp://${u}:${p}@${ipAddress}:${camPort}/cam/realmonitor?channel=${camChannel}&subtype=${camSubtype}`);
    }
  }, [ipAddress, camUser, camPass, camPort, camChannel, camSubtype, isCustomRtsp]);

  // Request & Check Audio Permission status to enumerate all outputs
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
        stream.getTracks().forEach(track => track.stop()); // release mic immediately
        toast.success("Audio output devices unlocked successfully!");
      }
    } catch (err) {
      toast.warning("Could not obtain mic permission. Default audio output will be used.");
    }
    await checkAudioDevicesPermission();
  };

  // Synthesize alarm sound and route to all output devices concurrently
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

          const now = ctx.currentTime;
          // Loop siren sweep pattern for exactly 5 seconds (7 cycles)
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

  // Blinking Tab Title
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

  // Load cameras & permission check on mount
  useEffect(() => {
    camerasAPI.getAll().then(({ data }) => setCameras(data)).catch(console.error);
    checkAudioDevicesPermission();
    
    const socket = connectSocket();
    
    // Process RTSP frames
    socket.on('rtsp_frame', (data) => {
      setRtspFrameUrl(data.image);
      setFaceDetected(data.face_detected);
      setMatchFound(data.match_found);
      setLiveMatchInfo(data.match_info || null);
      if (data.match_found && data.match_info) {
        triggerAlert(data.match_info);
      }
    });

    socket.on('new_sighting', (data) => {
      toast.error(`🚨 Match: ${data.criminal_name} sighted at ${data.location}!`, { autoClose: 10000 });
    });

    return () => {
      socket.off('rtsp_frame');
      socket.off('new_sighting');
      stopTitleBlink();
    };
  }, [triggerAlert]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopWebcam();
      stopRtsp();
      stopTitleBlink();
    };
  }, []);

  // Canvas drawing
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

  // Webcam Capture Functions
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

  // RTSP / CP PLUS control
  const startRtsp = async () => {
    if (!rtspUrl) {
      toast.error('Configure IP address and user credentials first.');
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
        toast.success('RTSP Stream background analyzer active');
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

  const isActive = webcamActive || rtspActive;
  const statusColor = matchFound ? '#ef4444' : faceDetected ? '#f59e0b' : '#10b981';
  const statusGlowClass = matchFound ? 'glow-red' : faceDetected ? 'glow-amber' : isActive ? 'glow-green' : '';
  const statusLabel = matchFound ? 'CRITICAL MATCH FOUND' : faceDetected ? 'MATCHING TARGET...' : isActive ? 'SYSTEM SECURED & ONLINE' : 'ANALYZER DISCONNECTED';

  return (
    <div className="app-layout">
      {/* Embedded CSS for premium UI styles and 0% CPU impact laser/glow animations */}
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
          left: 0;
          right: 0;
          height: 3px;
          background: linear-gradient(90deg, transparent, rgba(59, 130, 246, 0.8), transparent);
          box-shadow: 0 0 8px rgba(59, 130, 246, 0.6);
          animation: scanner-laser-line 3s infinite linear;
          pointer-events: none;
          z-index: 10;
        }
        .laser-line.scanning-match {
          background: linear-gradient(90deg, transparent, rgba(239, 68, 68, 0.9), transparent);
          box-shadow: 0 0 10px rgba(239, 68, 68, 0.7);
        }
        
        .glass-panel {
          background: var(--bg-card);
          border: 1px solid var(--border);
          border-radius: 12px;
          box-shadow: var(--shadow-sm);
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .glass-panel:hover {
          border-color: var(--border-focus);
          box-shadow: var(--shadow-md);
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
          flex: 1;
          padding: 10px 18px;
          border-radius: 8px;
          font-weight: 600;
          font-size: 13px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          border: 1px solid transparent;
          transition: all 0.2s ease;
        }
      `}</style>

      <Navbar />
      <main className="main-content">
        <div className="page-header">
          <h2>Surveillance Hub</h2>
          <p>Real-time stream telemetry and facial biometric match analyzer</p>
        </div>

        {/* Audio Output permission Banner */}
        {!hasAudioPermissions && (
          <div style={{
            background: 'rgba(59, 130, 246, 0.06)',
            border: '1px solid rgba(59, 130, 246, 0.25)',
            borderRadius: '10px',
            padding: '14px 20px',
            marginBottom: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px'
          }}>
            <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              🔊 <strong>Bypass DND Multi-Device Output:</strong> Grant permission to ensure warnings play concurrently on wired speakers, headphones, and HDMI displays.
            </div>
            <button className="btn btn-primary btn-sm" onClick={requestAudioPermission} style={{ borderRadius: '6px' }}>
              Authorize Speakers
            </button>
          </div>
        )}

        {/* Feed source selector pills */}
        <div style={{ display: 'inline-flex', background: 'var(--bg-secondary)', padding: '4px', borderRadius: '10px', marginBottom: '24px', border: '1px solid var(--border)' }}>
          {['webcam', 'rtsp'].map(src => (
            <button
              key={src}
              onClick={() => { if (isActive) return; setFeedSource(src); }}
              style={{
                padding: '8px 20px',
                borderRadius: '8px',
                border: 'none',
                cursor: isActive ? 'not-allowed' : 'pointer',
                fontWeight: 600,
                fontSize: '13px',
                background: feedSource === src ? 'var(--accent)' : 'transparent',
                color: feedSource === src ? '#ffffff' : 'var(--text-secondary)',
                opacity: isActive && feedSource !== src ? 0.35 : 1,
                transition: 'all 0.2s',
              }}
            >
              {src === 'webcam' ? 'Local Video Node' : 'CP PLUS / RTSP Terminal'}
            </button>
          ))}
        </div>

        <div className="surveillance-container">
          {/* Main surveillance screen */}
          <div>
            <div className={`feed-frame ${statusGlowClass}`}>
              {/* Futuristic CSS Sweep laser line */}
              {isActive && (
                <div className={`laser-line ${matchFound ? 'scanning-match' : ''}`} />
              )}

              {feedSource === 'webcam' ? (
                <>
                  <video ref={videoRef} width={640} height={480} muted playsInline
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: webcamActive ? 'block' : 'none' }} />
                  <canvas ref={overlayCanvasRef} width={640} height={480}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5 }} />
                  <canvas ref={canvasRef} width={640} height={480} style={{ display: 'none' }} />
                  {!webcamActive && (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                      <HiOutlineVideoCamera style={{ fontSize: '56px', marginBottom: 12, opacity: 0.35 }} />
                      <p style={{ fontSize: '14px', fontWeight: 500 }}>System Ready. Initialize local node connection.</p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {rtspFrameUrl ? (
                    <img src={rtspFrameUrl} alt="RTSP Feed" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  ) : (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                      <HiOutlineVideoCamera style={{ fontSize: '56px', marginBottom: 12, opacity: 0.35 }} />
                      <p style={{ fontSize: '14px', fontWeight: 500 }}>Enter camera IP address and credentials to stream.</p>
                    </div>
                  )}
                </>
              )}

              {/* Status Header */}
              {isActive && (
                <div style={{
                  position: 'absolute',
                  top: 14,
                  left: 14,
                  background: 'rgba(9, 9, 14, 0.85)',
                  backdropFilter: 'blur(6px)',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: statusColor,
                  letterSpacing: '1px',
                  border: `1px solid ${statusColor}`,
                  zIndex: 20
                }}>
                  {statusLabel}
                </div>
              )}
              {processingFrame && (
                <div style={{
                  position: 'absolute',
                  top: 14,
                  right: 14,
                  background: 'rgba(9, 9, 14, 0.75)',
                  backdropFilter: 'blur(6px)',
                  borderRadius: '6px',
                  padding: '5px 10px',
                  fontSize: '10px',
                  color: '#94a3b8',
                  letterSpacing: '0.5px',
                  zIndex: 20
                }}>
                  MATCHING FACIAL MAP...
                </div>
              )}
            </div>

            {/* Quick action buttons */}
            <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
              {feedSource === 'webcam' ? (
                !webcamActive
                  ? <button className="btn btn-primary feed-btn" onClick={startWebcam}><HiOutlineVideoCamera style={{ fontSize: 18 }} /> Initialize Webcam Node</button>
                  : <button className="btn btn-danger feed-btn" onClick={stopWebcam}><HiOutlineStop style={{ fontSize: 18 }} /> Terminate Webcam Feed</button>
              ) : (
                !rtspActive
                  ? <button className="btn btn-primary feed-btn" onClick={startRtsp}><HiOutlineVideoCamera style={{ fontSize: 18 }} /> Establish IP Camera Feed</button>
                  : <button className="btn btn-danger feed-btn" onClick={stopRtsp}><HiOutlineStop style={{ fontSize: 18 }} /> Terminate IP stream</button>
              )}
            </div>
          </div>

          {/* Right Side Settings Dashboard */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* IP Camera Settings Form */}
            {feedSource === 'rtsp' && !rtspActive && (
              <div className="glass-panel" style={{ padding: '20px' }}>
                <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: 14 }}>CP PLUS IP Gateway</h4>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '12px', marginBottom: 14, cursor: 'pointer', color: 'var(--text-secondary)' }}>
                  <input type="checkbox" checked={isCustomRtsp} onChange={e => setIsCustomRtsp(e.target.checked)} />
                  Use custom RTSP URL
                </label>
                {isCustomRtsp ? (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">RTSP URL</label>
                    <input className="form-input" value={rtspUrl} onChange={e => setRtspUrl(e.target.value)} placeholder="rtsp://admin:pass@ip:port/..." />
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">Camera IP Address</label>
                      <input className="form-input" value={ipAddress} onChange={e => setIpAddress(e.target.value)} placeholder="e.g. 192.168.1.108" />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label">Username</label>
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
                      <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px', fontSize: '9px', color: 'var(--text-muted)', wordBreak: 'break-all', fontFamily: 'monospace' }}>
                        {rtspUrl}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Audio Outputs Configuration */}
            <div className="glass-panel" style={{ padding: '20px' }}>
              <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <HiOutlineVolumeUp style={{ color: 'var(--accent)' }} /> Alarm Output Sinks
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '180px', overflowY: 'auto', marginBottom: 12 }}>
                {audioDevicesRef.current.length === 0 ? (
                  <p style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: '1.4' }}>No speaker arrays found. Default system output is active.</p>
                ) : (
                  audioDevicesRef.current.map((d, i) => (
                    <div key={d.deviceId || i} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '11px', color: 'var(--text-secondary)', padding: '6px 0', borderBottom: i < audioDevicesRef.current.length - 1 ? '1px solid var(--border)' : 'none' }}>
                      <span style={{ fontSize: '12px' }}>🔊</span>
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', width: '100%' }}>
                        {d.label || `Speaker Port ${i + 1}`}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <button className="btn btn-outline btn-sm" style={{ width: '100%', fontSize: '11px', borderRadius: '6px' }} onClick={playAlertSound}>
                Trigger Alarm Test
              </button>
            </div>

            {/* Live Telemetry Panel */}
            {isActive && (
              <div className="glass-panel" style={{ padding: '20px' }}>
                <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: 12 }}>Biometric Telemetry</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                    <span style={{ color: 'var(--text-muted)' }}>Scan Status</span>
                    <span style={{ color: '#10b981', fontWeight: 700 }}>Biometrics Active</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                    <span style={{ color: 'var(--text-muted)' }}>Face Spotted</span>
                    <span style={{ color: faceDetected ? '#f59e0b' : 'var(--text-muted)', fontWeight: 700 }}>{faceDetected ? 'Yes' : 'No'}</span>
                  </div>
                  {liveMatchInfo && (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                        <span style={{ color: 'var(--text-muted)' }}>Identified Target</span>
                        <span style={{ color: liveMatchInfo.is_criminal ? '#ef4444' : '#f97316', fontWeight: 800 }}>{liveMatchInfo.name}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Scan Match Score</span>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 800 }}>{liveMatchInfo.confidence_score?.toFixed(1)}%</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* 🚨🚨 RED ALERT MODAL (Command Lockout Panel) 🚨🚨 */}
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
                style={{ background: 'rgba(0,0,0,0.25)', border: 'none', color: '#fff', borderRadius: '50%', width: 26, height: 26, cursor: 'pointer', fontWeight: 'bold', fontSize: 13, display: 'flex', alignItems: 'center', justifyAll: 'center' }}
              >
                ✕
              </button>
            </div>

            {/* Content */}
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ display: 'flex', gap: '24px', flexDirection: 'row' }}>
                {/* Photo Comparer */}
                <div style={{ flexShrink: 0 }}>
                  <div style={{ position: 'relative', width: '136px', height: '180px', background: '#1c070a', borderRadius: '10px', overflow: 'hidden', border: '2px solid #ef4444', boxShadow: '0 4px 12px rgba(0,0,0,0.5)' }}>
                    {activeAlert.main_photo ? (
                      <img 
                        src={`data:image/jpeg;base64,${activeAlert.main_photo}`} 
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                        alt={activeAlert.name}
                      />
                    ) : (
                      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '50px' }}>👤</div>
                    )}
                    <div style={{
                      position: 'absolute', bottom: 0, left: 0, right: 0,
                      background: 'rgba(220, 38, 38, 0.95)', color: '#fff',
                      fontSize: '9px', fontWeight: 900, textAlign: 'center',
                      padding: '5px 0', letterSpacing: '1px'
                    }}>
                      DATABASE PROFILE
                    </div>
                  </div>
                </div>

                {/* Metadata card */}
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div>
                    <span style={{ fontSize: '10px', color: '#ef4444', fontWeight: 800, letterSpacing: '1.5px', textTransform: 'uppercase', fontFamily: 'monospace' }}>
                      ALERT CLASSIFICATION
                    </span>
                    <h3 style={{ margin: '2px 0', fontSize: '24px', fontWeight: 900, color: '#fff', letterSpacing: '-0.5px' }}>{activeAlert.name}</h3>
                    <p style={{ margin: 0, fontSize: '12px', color: '#94a3b8' }}>
                      Biometric ID: <strong style={{ color: '#3b82f6', fontFamily: 'monospace' }}>{activeAlert.person_id || activeAlert.criminal_id}</strong>
                    </p>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', borderTop: '1px solid #3a0d13', borderBottom: '1px solid #3a0d13', padding: '12px 0', fontSize: '12px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Age / Gender</span>
                      <strong style={{ color: '#f1f5f9' }}>{activeAlert.age || 'N/A'} / {activeAlert.gender || 'N/A'}</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Scan Confidence</span>
                      <strong style={{ color: '#ef4444', fontSize: '15px', fontFamily: 'monospace' }}>{activeAlert.confidence_score?.toFixed(2)}%</strong>
                    </div>

                    {activeAlert.is_criminal ? (
                      <>
                        <div style={{ gridColumn: 'span 2' }}>
                          <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Offenses Committed</span>
                          <strong style={{ color: '#fca5a5' }}>{activeAlert.crime_committed || 'N/A'}</strong>
                        </div>
                        <div>
                          <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Wanted Status</span>
                          <span style={{
                            display: 'inline-block', marginTop: '2px', background: '#3b080f', color: '#f87171',
                            fontSize: '9px', fontWeight: 800, padding: '2px 8px', borderRadius: '4px', border: '1px solid #7f1d1d'
                          }}>
                            {activeAlert.status?.toUpperCase() || 'WANTED'}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div style={{ gridColumn: 'span 2' }}>
                        <span style={{ display: 'block', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Active Input Source</span>
                        <strong style={{ color: '#f1f5f9' }}>{feedSource === 'webcam' ? 'Control Room Local Webcam' : 'IP Gate Entrance Camera'}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Status Banner */}
              <div style={{
                background: 'rgba(16, 185, 129, 0.06)',
                border: '1px solid rgba(16, 185, 129, 0.2)',
                borderRadius: '8px',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '11px',
                color: '#34d399'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <HiOutlineMail style={{ fontSize: '16px' }} />
                  <span>SIMULATED SMTP NOTIFICATION DISPATCHED TO DUTY OFFICER</span>
                </div>
                <strong style={{ background: '#064e3b', padding: '2px 6px', borderRadius: '4px', fontSize: '9px' }}>SENT</strong>
              </div>

              {/* Multi-device Warning notice */}
              <div style={{
                background: 'rgba(59, 130, 246, 0.06)',
                border: '1px solid rgba(59, 130, 246, 0.18)',
                borderRadius: '8px',
                padding: '12px 16px',
                fontSize: '10px',
                lineHeight: '1.4',
                color: '#93c5fd'
              }}>
                <strong style={{ display: 'block', color: '#60a5fa', marginBottom: '3px' }}>🔊 BYPASS DND BROADCAST IN PROGRESS</strong>
                Alarm signals are routed to all speakers and HDMI displays. Flashing window title provides persistent visual alert.
              </div>
            </div>

            {/* Modal actions */}
            <div style={{
              background: '#1d060a',
              borderTop: '1px solid #3a0d13',
              padding: '14px 24px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <span style={{ fontSize: '10px', color: '#fca5a5', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase' }}>
                Incident Acknowledgement Required
              </span>
              <button 
                onClick={() => { setShowAlertModal(false); stopTitleBlink(); }}
                style={{
                  background: '#dc2626', color: '#fff', border: 'none', borderRadius: '6px',
                  padding: '10px 20px', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                  textTransform: 'uppercase', letterSpacing: '0.5px', transition: 'all 0.2s',
                  boxShadow: '0 2px 8px rgba(220, 38, 38, 0.4)'
                }}
              >
                Acknowledge Match Hit
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
