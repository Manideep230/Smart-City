import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { mobileCameraAPI } from '../services/api';
import { connectSocket } from '../services/socket';
import { toast } from 'react-toastify';

const FRAME_INTERVAL_MS = 2500; // send a frame every 2.5 s for recognition

export default function MobileCamera() {
  const [isLive, setIsLive] = useState(false);
  const [cameraName, setCameraName] = useState('Mobile Node 1');
  const [location, setLocation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [cameraId, setCameraId] = useState(null);
  const [matches, setMatches] = useState([]);
  const [framesSent, setFramesSent] = useState(0);
  const [processingFrame, setProcessingFrame] = useState(false);
  const [locationError, setLocationError] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const watchIdRef = useRef(null);
  const frameIntervalRef = useRef(null);
  const cameraIdRef = useRef(null);
  const navigate = useNavigate();

  // ── Location ───────────────────────────────────────────────
  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => { setLocationError(true); setLocation({ lat: 0, lng: 0 }); }
      );
    } else {
      setLocation({ lat: 0, lng: 0 });
    }
  }, []);

  // ── Socket alerts ──────────────────────────────────────────
  useEffect(() => {
    const socket = connectSocket();
    socket.on('new_sighting', (data) => {
      toast.error(`🚨 MATCH: ${data.criminal_name} at ${data.location}!`, { autoClose: 10000 });
    });
    return () => socket.off('new_sighting');
  }, []);

  // ── Frame capture and send ─────────────────────────────────
  const captureAndSend = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current || !cameraIdRef.current) return;
    if (processingFrame) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, 320, 240);
    const frameB64 = canvas.toDataURL('image/jpeg', 0.7);

    setProcessingFrame(true);
    try {
      const res = await mobileCameraAPI.processFrame({
        frame: frameB64,
        camera_id: cameraIdRef.current,
        location: cameraName,
      });
      const found = res.data?.matches || [];
      if (found.length > 0) {
        setMatches(prev => [...found.map(m => ({ ...m, ts: Date.now() })), ...prev].slice(0, 20));
        found.forEach(m => toast.error(`🚨 MATCH: ${m.name}!`, { autoClose: 8000 }));
      }
      setFramesSent(n => n + 1);
    } catch (err) {
      // Non-critical — just log
      console.warn('[MobileLive] Frame send error:', err?.response?.data || err.message);
    } finally {
      setProcessingFrame(false);
    }
  }, [cameraName, processingFrame]);

  // ── Start stream ───────────────────────────────────────────
  const startStream = async () => {
    setLoading(true);
    try {
      // Use 'user' (front) camera or any — works on both desktop and mobile
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        // Fallback: accept any camera
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;

      const res = await mobileCameraAPI.startSession({
        camera_name: cameraName,
        lat: location?.lat || 0,
        lng: location?.lng || 0,
      });

      const camId = res.data.camera_id;
      setCameraId(camId);
      cameraIdRef.current = camId;
      setIsLive(true);
      setMatches([]);
      setFramesSent(0);
      toast.success('🟢 You are now LIVE on the CriminalWatch network');

      // Start location tracking
      if (navigator.geolocation) {
        watchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => {},
          { enableHighAccuracy: true, maximumAge: 10000 }
        );
      }

      // Start frame sending loop
      frameIntervalRef.current = setInterval(() => captureAndSend(), FRAME_INTERVAL_MS);

    } catch (err) {
      console.error(err);
      if (err.name === 'NotAllowedError') {
        toast.error('Camera permission denied. Please allow camera access in browser settings.');
      } else if (err.name === 'NotFoundError') {
        toast.error('No camera found on this device.');
      } else {
        toast.error('Failed to start stream: ' + (err.message || 'Unknown error'));
      }
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    } finally {
      setLoading(false);
    }
  };

  // ── Stop stream ────────────────────────────────────────────
  const stopStream = async () => {
    setLoading(true);
    try {
      clearInterval(frameIntervalRef.current);
      if (watchIdRef.current) navigator.geolocation.clearWatch(watchIdRef.current);
      if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
      if (cameraIdRef.current) await mobileCameraAPI.stopSession(cameraIdRef.current);
      setIsLive(false);
      setCameraId(null);
      cameraIdRef.current = null;
      toast.info('Stream stopped');
    } catch (err) {
      console.error(err);
      toast.error('Error stopping stream');
    } finally {
      setLoading(false);
    }
  };

  // ── Cleanup on unmount ─────────────────────────────────────
  useEffect(() => {
    return () => {
      clearInterval(frameIntervalRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
      if (cameraIdRef.current) mobileCameraAPI.stopSession(cameraIdRef.current).catch(() => {});
    };
  }, []);

  return (
    <div style={{
      minHeight: '100vh', background: 'linear-gradient(135deg, #0a0e1a 0%, #0f1629 50%, #0a0e1a 100%)',
      color: '#e2e8f0', fontFamily: "'Inter', sans-serif", display: 'flex', flexDirection: 'column'
    }}>

      {/* ── Header ── */}
      <div style={{
        padding: '16px 24px', borderBottom: '1px solid rgba(99,102,241,0.2)',
        background: 'rgba(15,22,41,0.95)', backdropFilter: 'blur(12px)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        position: 'sticky', top: 0, zIndex: 100
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            width: '38px', height: '38px', borderRadius: '10px',
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px'
          }}>📱</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '16px' }}>Mobile Live Stream</div>
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>CriminalWatch Surveillance</div>
          </div>
          {isLive && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)',
              borderRadius: '20px', padding: '4px 12px'
            }}>
              <div style={{
                width: '8px', height: '8px', borderRadius: '50%', background: '#ef4444',
                animation: 'pulse 1.5s infinite'
              }} />
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#f87171' }}>LIVE</span>
            </div>
          )}
        </div>
        <button
          onClick={() => navigate(-1)}
          style={{
            background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.3)',
            color: '#a5b4fc', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer',
            fontSize: '13px', fontWeight: 500
          }}
        >← Back</button>
      </div>

      {/* ── Main Content ── */}
      <div style={{ display: 'flex', flex: 1, gap: 0, flexWrap: 'wrap' }}>

        {/* ── Left: Camera Feed ── */}
        <div style={{ flex: '1 1 540px', display: 'flex', flexDirection: 'column', padding: '20px' }}>

          {/* Camera Preview Box */}
          <div style={{
            background: '#000', borderRadius: '16px', overflow: 'hidden',
            border: `2px solid ${isLive ? 'rgba(239,68,68,0.5)' : 'rgba(99,102,241,0.3)'}`,
            position: 'relative', minHeight: '360px',
            boxShadow: isLive ? '0 0 30px rgba(239,68,68,0.15)' : '0 4px 20px rgba(0,0,0,0.4)'
          }}>
            <video
              ref={videoRef}
              autoPlay playsInline muted
              style={{ width: '100%', display: 'block', objectFit: 'cover', maxHeight: '480px' }}
            />
            <canvas ref={canvasRef} style={{ display: 'none' }} />

            {!isLive && (
              <div style={{
                position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center', gap: '12px'
              }}>
                <div style={{ fontSize: '56px' }}>📷</div>
                <p style={{ color: '#94a3b8', fontSize: '14px' }}>Camera preview will appear here</p>
              </div>
            )}

            {/* Camera overlay info */}
            {isLive && (
              <>
                <div style={{
                  position: 'absolute', top: '12px', left: '12px',
                  background: 'rgba(0,0,0,0.6)', borderRadius: '8px', padding: '6px 10px',
                  fontSize: '12px', color: '#94a3b8'
                }}>
                  📍 {location ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}` : 'Getting location...'}
                </div>
                <div style={{
                  position: 'absolute', bottom: '12px', right: '12px',
                  background: 'rgba(0,0,0,0.6)', borderRadius: '8px', padding: '6px 10px',
                  fontSize: '12px', display: 'flex', gap: '8px', alignItems: 'center'
                }}>
                  <span style={{ color: '#94a3b8' }}>Frames: {framesSent}</span>
                  {processingFrame && <span style={{ color: '#fbbf24' }}>● Analyzing</span>}
                </div>
              </>
            )}
          </div>

          {/* ── Setup & Controls ── */}
          <div style={{
            marginTop: '16px', background: 'rgba(15,22,41,0.8)', borderRadius: '12px',
            border: '1px solid rgba(99,102,241,0.2)', padding: '20px'
          }}>
            {!isLive && (
              <div style={{ marginBottom: '16px' }}>
                <label style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Stream Name
                </label>
                <input
                  value={cameraName}
                  onChange={e => setCameraName(e.target.value)}
                  placeholder="e.g. North Gate, Market Area..."
                  style={{
                    width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(99,102,241,0.3)',
                    color: '#e2e8f0', padding: '10px 14px', borderRadius: '8px',
                    fontSize: '14px', outline: 'none', boxSizing: 'border-box'
                  }}
                />
                {locationError && (
                  <p style={{ fontSize: '12px', color: '#f59e0b', marginTop: '8px' }}>
                    ⚠️ Location not available — streaming without GPS coords
                  </p>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              {!isLive ? (
                <button
                  onClick={startStream}
                  disabled={loading || !cameraName.trim()}
                  style={{
                    flex: 1, padding: '12px', borderRadius: '10px', border: 'none',
                    background: loading ? '#374151' : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                    color: '#fff', fontSize: '15px', fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  {loading ? '⏳ Starting...' : '🟢 Go Live'}
                </button>
              ) : (
                <button
                  onClick={stopStream}
                  disabled={loading}
                  style={{
                    flex: 1, padding: '12px', borderRadius: '10px', border: 'none',
                    background: loading ? '#374151' : 'linear-gradient(135deg, #ef4444, #dc2626)',
                    color: '#fff', fontSize: '15px', fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer'
                  }}
                >
                  {loading ? '⏳ Stopping...' : '🔴 Stop Stream'}
                </button>
              )}
            </div>

            {isLive && (
              <div style={{
                marginTop: '14px', padding: '10px 14px', borderRadius: '8px',
                background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)',
                fontSize: '12px', color: '#4ade80'
              }}>
                ✅ Face recognition active — scanning every {FRAME_INTERVAL_MS / 1000}s. Matches will trigger alerts automatically.
              </div>
            )}
          </div>
        </div>

        {/* ── Right: Match Feed ── */}
        <div style={{
          flex: '0 0 300px', padding: '20px 20px 20px 0', display: 'flex', flexDirection: 'column', gap: '12px'
        }}>
          <div style={{ fontWeight: 700, fontSize: '14px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            🎯 Detection Feed
          </div>

          {matches.length === 0 ? (
            <div style={{
              flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
              justifyContent: 'center', gap: '12px', minHeight: '200px',
              background: 'rgba(15,22,41,0.8)', borderRadius: '12px',
              border: '1px solid rgba(99,102,241,0.15)', padding: '24px'
            }}>
              <div style={{ fontSize: '36px', opacity: 0.4 }}>🕵️</div>
              <p style={{ color: '#4b5563', fontSize: '13px', textAlign: 'center' }}>
                {isLive ? 'No matches detected yet' : 'Start stream to enable detection'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', overflowY: 'auto', maxHeight: 'calc(100vh - 200px)' }}>
              {matches.map((m, i) => (
                <div key={i} style={{
                  background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.35)',
                  borderRadius: '10px', padding: '14px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <div style={{ fontSize: '18px' }}>🚨</div>
                    <div style={{ fontWeight: 700, color: '#f87171', fontSize: '14px' }}>{m.name || 'Unknown'}</div>
                  </div>
                  <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                    Confidence: <span style={{ color: '#fbbf24', fontWeight: 600 }}>
                      {(m.similarity * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                    {new Date(m.ts).toLocaleTimeString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
        input:focus { border-color: rgba(99,102,241,0.6) !important; box-shadow: 0 0 0 3px rgba(99,102,241,0.15); }
      `}</style>
    </div>
  );
}
