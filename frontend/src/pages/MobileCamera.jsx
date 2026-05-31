import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { mobileCameraAPI } from '../services/api';
import { toast } from 'react-toastify';

export default function MobileCamera() {
  const [isLive, setIsLive] = useState(false);
  const [cameraName, setCameraName] = useState('Mobile Node 1');
  const [location, setLocation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [cameraId, setCameraId] = useState(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const watchIdRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    // Initial location check
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) => toast.error('Location permission required to go live.')
      );
    }
  }, []);

  // Update backend location whenever location changes while live
  useEffect(() => {
    if (isLive && cameraId && location) {
      mobileCameraAPI.startSession({
        camera_name: cameraName,
        lat: location.lat,
        lng: location.lng
      }).catch(console.error);
    }
  }, [location, isLive, cameraId, cameraName]);

  const startStream = async () => {
    if (!location) {
      toast.error('Waiting for location data. Please ensure permissions are granted.');
      return;
    }
    
    setLoading(true);
    try {
      // 1. Get user media (camera)
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }, // Rear camera
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      // 2. Start session with backend
      const res = await mobileCameraAPI.startSession({
        camera_name: cameraName,
        lat: location.lat,
        lng: location.lng
      });
      
      setCameraId(res.data.camera_id);
      setIsLive(true);
      toast.success('You are now LIVE on the CriminalWatch network.');
      
      // Start continuous location tracking
      if (navigator.geolocation) {
        watchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          (err) => console.error('Watch error:', err),
          { enableHighAccuracy: true, maximumAge: 10000 }
        );
      }
      
    } catch (err) {
      console.error(err);
      toast.error('Failed to access camera or start session.');
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
    } finally {
      setLoading(false);
    }
  };

  const stopStream = async () => {
    setLoading(true);
    try {
      if (watchIdRef.current) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
      if (cameraId) {
        await mobileCameraAPI.stopSession(cameraId);
      }
      setIsLive(false);
      setCameraId(null);
      toast.info('Stream stopped.');
    } catch (err) {
      console.error(err);
      toast.error('Error stopping stream.');
    } finally {
      setLoading(false);
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
      if (isLive && cameraId) {
        mobileCameraAPI.stopSession(cameraId).catch(console.error);
      }
    };
  }, [isLive, cameraId]);

  return (
    <div style={{ height: '100vh', width: '100vw', background: '#000', color: '#fff', display: 'flex', flexDirection: 'column' }}>
      
      {/* Header */}
      <div style={{ padding: '15px 20px', background: '#1a1e3e', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          📱 Mobile Node
          {isLive && <span style={{ background: '#ef4444', color: '#fff', fontSize: '12px', padding: '2px 8px', borderRadius: '12px', animation: 'pulse 2s infinite' }}>LIVE</span>}
        </h2>
        <button onClick={() => navigate('/login')} style={{ background: 'transparent', border: '1px solid #444', color: '#fff', padding: '5px 10px', borderRadius: '4px' }}>
          Back
        </button>
      </div>

      {/* Video Area */}
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
        <video 
          ref={videoRef}
          autoPlay 
          playsInline 
          muted 
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: isLive ? 'block' : 'none' }}
        />
        
        {!isLive && (
          <div style={{ textAlign: 'center', padding: '20px' }}>
            <div style={{ fontSize: '48px', marginBottom: '10px' }}>📷</div>
            <p style={{ color: '#aaa' }}>Ready to stream.</p>
            <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '300px', margin: '20px auto' }}>
              <input 
                value={cameraName}
                onChange={e => setCameraName(e.target.value)}
                placeholder="Camera Name (e.g. North Gate)"
                style={{ background: '#1a1e3e', border: '1px solid #444', color: '#fff', padding: '10px', borderRadius: '8px' }}
              />
            </div>
          </div>
        )}

        {isLive && (
          <div style={{ position: 'absolute', top: '20px', right: '20px', background: 'rgba(0,0,0,0.5)', padding: '5px 10px', borderRadius: '4px', fontSize: '12px' }}>
            REC • {location?.lat.toFixed(4)}, {location?.lng.toFixed(4)}
          </div>
        )}
      </div>

      {/* Controls */}
      <div style={{ padding: '20px', background: '#1a1e3e', display: 'flex', justifyContent: 'center' }}>
        {!isLive ? (
          <button 
            onClick={startStream}
            disabled={loading || !location}
            style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '15px 40px', borderRadius: '30px', fontSize: '18px', fontWeight: 'bold', width: '100%', maxWidth: '300px', cursor: location ? 'pointer' : 'not-allowed', opacity: location ? 1 : 0.5 }}
          >
            {loading ? 'Starting...' : 'Go Live'}
          </button>
        ) : (
          <button 
            onClick={stopStream}
            disabled={loading}
            style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '15px 40px', borderRadius: '30px', fontSize: '18px', fontWeight: 'bold', width: '100%', maxWidth: '300px', cursor: 'pointer' }}
          >
            {loading ? 'Stopping...' : 'Stop Stream'}
          </button>
        )}
      </div>

    </div>
  );
}
