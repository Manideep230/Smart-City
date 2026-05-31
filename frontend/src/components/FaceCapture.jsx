import { useRef, useState, useEffect, useCallback } from 'react';

/**
 * FaceCapture — reusable webcam face capture component.
 * mode: 'enroll' | 'verify'
 * onComplete(frames: string[]) — called with array of base64 JPEG frames
 */
export default function FaceCapture({ mode = 'enroll', onComplete, onCancel, customerName = '' }) {
  const videoRef  = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);

  const [phase, setPhase]       = useState('idle');   // idle | countdown | capturing | done | error
  const [countdown, setCountdown] = useState(3);
  const [captured, setCaptured] = useState(0);
  const [frames, setFrames]     = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [preview, setPreview]   = useState(null);

  const TARGET_FRAMES = mode === 'enroll' ? 30 : 10;

  // ── Camera lifecycle ───────────────────────────────────────
  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setPhase('idle');
    } catch (err) {
      setErrorMsg('Camera access denied. Please allow webcam permission and retry.');
      setPhase('error');
    }
  };

  const stopCamera = () => {
    clearInterval(intervalRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  };

  // ── Countdown → Capture ────────────────────────────────────
  const beginCapture = () => {
    setFrames([]);
    setCaptured(0);
    setPreview(null);
    setPhase('countdown');
    let c = 3;
    setCountdown(c);
    const tick = setInterval(() => {
      c -= 1;
      setCountdown(c);
      if (c <= 0) {
        clearInterval(tick);
        startCapturing();
      }
    }, 1000);
  };

  const captureFrame = useCallback(() => {
    const video  = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return null;
    canvas.width  = video.videoWidth  || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.80);
  }, []);

  const startCapturing = useCallback(() => {
    setPhase('capturing');
    const collected = [];
    intervalRef.current = setInterval(() => {
      const frame = captureFrame();
      if (frame) {
        collected.push(frame);
        setCaptured(collected.length);
        if (collected.length === 1) setPreview(frame);
        if (collected.length >= TARGET_FRAMES) {
          clearInterval(intervalRef.current);
          setFrames(collected);
          setPhase('done');
        }
      }
    }, 200);   // 5 fps
  }, [captureFrame, TARGET_FRAMES]);

  const handleSubmit = () => {
    stopCamera();
    onComplete(frames);
  };

  const handleRetry = () => {
    setFrames([]);
    setCaptured(0);
    setPreview(null);
    setPhase('idle');
    startCamera();
  };

  // ── Render helpers ─────────────────────────────────────────
  const modeLabel   = mode === 'enroll' ? 'Face Enrollment' : 'Identity Verification';
  const modeColor   = mode === 'enroll' ? '#16a34a' : '#2563eb';
  const modeIcon    = mode === 'enroll' ? '🪪' : '🔍';
  const progressPct = Math.round((captured / TARGET_FRAMES) * 100);

  return (
    <div className="face-capture-wrapper">
      {/* Header */}
      <div className="face-capture-header" style={{ borderLeftColor: modeColor }}>
        <span style={{ fontSize: 22 }}>{modeIcon}</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-primary)' }}>{modeLabel}</div>
          {customerName && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Customer: {customerName}</div>}
        </div>
        <span style={{
          marginLeft: 'auto', background: mode === 'enroll' ? 'var(--success-glow)' : 'var(--accent-glow)',
          color: modeColor, borderRadius: 20, padding: '2px 10px', fontSize: 11, fontWeight: 600
        }}>
          {mode === 'enroll' ? 'ENROLL' : 'VERIFY'}
        </span>
      </div>

      {/* Instruction */}
      <div className="face-capture-tip">
        {phase === 'idle'       && '👤 Position your face in the centre of the frame, then click Start.'}
        {phase === 'countdown'  && `⏱ Get ready… ${countdown}`}
        {phase === 'capturing'  && '📸 Hold still — capturing frames…'}
        {phase === 'done'       && '✅ Capture complete! Review and confirm.'}
        {phase === 'error'      && `❌ ${errorMsg}`}
      </div>

      {/* Video + overlay */}
      <div className="face-video-container" style={{ borderColor: phase === 'capturing' ? modeColor : undefined }}>
        <video ref={videoRef} className="face-video" muted playsInline autoPlay />
        <canvas ref={canvasRef} style={{ display: 'none' }} />

        {/* Face guide overlay */}
        <svg className="face-guide-overlay" viewBox="0 0 640 480" preserveAspectRatio="none">
          <ellipse cx="320" cy="220" rx="130" ry="165"
            fill="none"
            stroke={phase === 'capturing' ? modeColor : 'rgba(255,255,255,0.5)'}
            strokeWidth="2.5"
            strokeDasharray={phase === 'capturing' ? '0' : '8 4'}
          />
          {phase === 'capturing' && (
            <ellipse cx="320" cy="220" rx="130" ry="165"
              fill="none" stroke={modeColor} strokeWidth="1" opacity="0.35"
            />
          )}
        </svg>

        {/* Countdown badge */}
        {phase === 'countdown' && (
          <div className="face-countdown-badge">{countdown}</div>
        )}

        {/* Progress ring */}
        {phase === 'capturing' && (
          <div className="face-progress-ring">
            <svg viewBox="0 0 64 64" width={64} height={64}>
              <circle cx="32" cy="32" r="28" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="4" />
              <circle cx="32" cy="32" r="28" fill="none" stroke={modeColor} strokeWidth="4"
                strokeDasharray={`${progressPct * 1.759} 175.9`}
                strokeLinecap="round"
                transform="rotate(-90 32 32)"
                style={{ transition: 'stroke-dasharray 0.2s' }}
              />
            </svg>
            <span className="face-progress-label">{progressPct}%</span>
          </div>
        )}

        {/* Done overlay */}
        {phase === 'done' && (
          <div className="face-done-overlay">
            <div className="face-done-check">✓</div>
            <div style={{ fontSize: 13, color: '#fff', fontWeight: 600 }}>{captured} frames captured</div>
          </div>
        )}
      </div>

      {/* Progress bar */}
      {(phase === 'capturing' || phase === 'done') && (
        <div className="face-progress-bar-track">
          <div className="face-progress-bar-fill"
            style={{ width: `${progressPct}%`, background: modeColor }} />
        </div>
      )}

      {/* Action buttons */}
      <div className="face-capture-actions">
        {phase === 'idle' && (
          <>
            <button className="btn btn-outline" onClick={onCancel}>Cancel</button>
            <button className="btn btn-primary" id="btn-start-capture" onClick={beginCapture}
              style={{ background: modeColor }}>
              ▶ Start Capture
            </button>
          </>
        )}
        {phase === 'capturing' && (
          <button className="btn btn-outline" onClick={() => { clearInterval(intervalRef.current); setPhase('idle'); }}>
            ✕ Cancel
          </button>
        )}
        {phase === 'done' && (
          <>
            <button className="btn btn-outline" onClick={handleRetry}>↻ Retry</button>
            <button className="btn btn-primary" id="btn-confirm-capture" onClick={handleSubmit}
              style={{ background: modeColor }}>
              ✓ Confirm &amp; Submit
            </button>
          </>
        )}
        {phase === 'error' && (
          <>
            <button className="btn btn-outline" onClick={onCancel}>Cancel</button>
            <button className="btn btn-primary" onClick={startCamera}>↻ Retry Camera</button>
          </>
        )}
      </div>
    </div>
  );
}
