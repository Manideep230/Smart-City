import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from './Navbar';
import { connectSocket } from '../services/socket';
import { toast } from 'react-toastify';
import { HiOutlineShieldExclamation, HiOutlineMail } from 'react-icons/hi';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export default function AppLayout({ children }) {
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [activeAlert, setActiveAlert] = useState(null);
  const [audioDevices, setAudioDevices] = useState([]);
  const lastAlertTimes = useRef({});
  const titleIntervalRef = useRef(null);

  const navigate = useNavigate();

  // Enumerate audio devices
  const loadAudioDevices = async () => {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        setAudioDevices(devices.filter(d => d.kind === 'audiooutput'));
      }
    } catch (e) {
      console.warn("Could not enumerate audio devices:", e);
    }
  };

  const playAlertSound = useCallback(() => {
    try {
      const uniqueDevices = [];
      const seenIds = new Set();
      const seenLabels = new Set();

      audioDevices.forEach(d => {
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
          if (ctx) {
            try { ctx.close(); } catch (_) {}
          }
        }
      });
    } catch (e) {
      console.error("Audio Alert failed:", e);
    }
  }, [audioDevices]);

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

  const triggerAlert = useCallback((matchInfo) => {
    const now = Date.now();
    const id = matchInfo.person_id || matchInfo.criminal_id;
    const lastAlertTime = lastAlertTimes.current[id] || 0;
    const cooldownPeriod = 15000; // 5s alert + 10s wait = 15s

    const isDifferentPerson = !activeAlert || (activeAlert.person_id || activeAlert.criminal_id) !== id;
    const timeElapsed = now - lastAlertTime;

    if (isDifferentPerson || (timeElapsed > cooldownPeriod)) {
      lastAlertTimes.current[id] = now;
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
  }, [activeAlert, playAlertSound]);

  useEffect(() => {
    loadAudioDevices();
    const socket = connectSocket();

    socket.on('new_sighting', (data) => {
      // Trigger global modal popup
      triggerAlert({
        name: data.criminal_name,
        person_id: data.criminal_id,
        is_criminal: data.criminal_status !== 'missing',
        confidence_score: 98.4,
        crime_committed: data.criminal_crimes || 'N/A',
        status: data.criminal_status || 'WANTED',
        main_photo: data.snapshot_image || null
      });
      toast.error(`🚨 ${data.criminal_name} spotted at ${data.location}!`, { autoClose: 8000 });
    });

    socket.on('rtsp_frame', (data) => {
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

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        {children}
      </main>

      {/* Global Red Alert Match Modal */}
      {showAlertModal && activeAlert && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(4, 4, 8, 0.95)',
          backdropFilter: 'blur(12px)',
          zIndex: 99999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px'
        }}>
          <div style={{
            background: 'rgba(20, 10, 12, 0.9)',
            border: '2px solid #ef4444',
            borderRadius: '16px',
            maxWidth: '560px',
            width: '100%',
            overflow: 'hidden',
            boxShadow: '0 0 60px rgba(239, 68, 68, 0.5)',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{
              background: activeAlert.is_criminal ? '#dc2626' : '#ea580c',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              color: '#ffffff'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <HiOutlineShieldExclamation style={{ fontSize: '22px' }} />
                <span style={{ fontWeight: 800, fontSize: '13px', letterSpacing: '2px', textTransform: 'uppercase' }}>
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

            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ display: 'flex', gap: '24px', flexDirection: 'row' }}>
                <div style={{ flexShrink: 0 }}>
                  <div style={{ position: 'relative', width: '136px', height: '180px', background: '#18181b', borderRadius: '10px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
                    {activeAlert.main_photo ? (
                      <img 
                        src={activeAlert.main_photo.startsWith('data:') ? activeAlert.main_photo : `${API_BASE}/api/criminals/${activeAlert.person_id}/image`} 
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                        alt={activeAlert.name}
                        onError={(e) => { e.target.src = 'https://via.placeholder.com/136x180?text=No+Photo'; }}
                      />
                    ) : (
                      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '50px' }}>👤</div>
                    )}
                    <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(220, 38, 38, 0.95)', color: '#fff', fontSize: '9px', fontWeight: 900, textAlign: 'center', padding: '5px 0', letterSpacing: '1px' }}>
                      DATABASE PROFILE
                    </div>
                  </div>
                </div>

                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div>
                    <span style={{ fontSize: '10px', color: '#ef4444', fontWeight: 800, letterSpacing: '1.5px', textTransform: 'uppercase' }}>Alert Classification</span>
                    <h3 style={{ margin: '2px 0', fontSize: '24px', fontWeight: 900, color: '#fff' }}>{activeAlert.name}</h3>
                    <p style={{ margin: 0, fontSize: '12px', color: '#a1a1aa' }}>
                      Biometric ID: <strong style={{ color: '#3b82f6', fontFamily: 'monospace' }}>{activeAlert.person_id || activeAlert.criminal_id}</strong>
                    </p>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', borderTop: '1px solid rgba(255,255,255,0.06)', borderBottom: '1px solid rgba(255,255,255,0.06)', padding: '12px 0', fontSize: '12px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '9px', color: '#a1a1aa', textTransform: 'uppercase' }}>Age / Gender</span>
                      <strong style={{ color: '#f4f4f5' }}>{activeAlert.age || 'N/A'} / {activeAlert.gender || 'N/A'}</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '9px', color: '#a1a1aa', textTransform: 'uppercase' }}>Confidence</span>
                      <strong style={{ color: '#ef4444', fontSize: '15px' }}>{activeAlert.confidence_score?.toFixed(2)}%</strong>
                    </div>

                    {activeAlert.is_criminal ? (
                      <>
                        <div style={{ gridColumn: 'span 2' }}>
                          <span style={{ display: 'block', fontSize: '9px', color: '#a1a1aa', textTransform: 'uppercase' }}>Crimes Listed</span>
                          <strong style={{ color: '#fca5a5' }}>{activeAlert.crime_committed || 'N/A'}</strong>
                        </div>
                        <div>
                          <span style={{ display: 'block', fontSize: '9px', color: '#a1a1aa', textTransform: 'uppercase' }}>Wanted Status</span>
                          <span style={{ display: 'inline-block', marginTop: '2px', background: '#3b080f', color: '#f87171', fontSize: '9px', fontWeight: 800, padding: '2px 8px', borderRadius: '4px', border: '1px solid #7f1d1d' }}>
                            {activeAlert.status?.toUpperCase() || 'WANTED'}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div style={{ gridColumn: 'span 2' }}>
                        <span style={{ display: 'block', fontSize: '9px', color: '#a1a1aa', textTransform: 'uppercase' }}>Active Input Source</span>
                        <strong style={{ color: '#f1f5f9' }}>Biometric CCTV Analytics Feed</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div style={{ background: 'rgba(16, 185, 129, 0.06)', border: '1px solid rgba(16, 185, 129, 0.2)', borderRadius: '8px', padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#34d399' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <HiOutlineMail style={{ fontSize: '16px' }} />
                  <span>SIMULATED EMAIL DISPATCHED TO DUTY OFFICER</span>
                </div>
                <strong style={{ background: '#064e3b', padding: '2px 6px', borderRadius: '4px', fontSize: '9px' }}>SENT</strong>
              </div>
            </div>

            <div style={{ background: 'rgba(25, 10, 12, 0.8)', borderTop: '1px solid rgba(255,255,255,0.06)', padding: '14px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
    </div>
  );
}
