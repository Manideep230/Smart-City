import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { criminalsAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import { HiOutlinePlus, HiOutlineTrash, HiOutlineCamera, HiOutlineVideoCamera } from 'react-icons/hi';

export default function RegisterCriminal() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captureResult, setCaptureResult] = useState(null);
  const [criminalId, setCriminalId] = useState(null);
  
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [stream, setStream] = useState(null);

  // 15s Scan state
  const [scanTimer, setScanTimer] = useState(15);
  const [scanInstruction, setScanInstruction] = useState('Position yourself clearly');
  const framesRef = useRef([]);
  const scanIntervalRef = useRef(null);
  const countdownRef = useRef(null);

  const [form, setForm] = useState({
    name: '', crimes: [''], contact_details: { phone: '', address: '', email: '' },
    date_of_entry: new Date().toISOString().split('T')[0], date_of_exit: 'Unknown',
    exitUnknown: true, status: 'in_jail', main_photo: '', additional_details: [{ key: '', value: '' }]
  });

  const updateField = (field, value) => setForm(prev => ({ ...prev, [field]: value }));
  const addCrime = () => setForm(prev => ({ ...prev, crimes: [...prev.crimes, ''] }));
  const removeCrime = (i) => setForm(prev => ({ ...prev, crimes: prev.crimes.filter((_, idx) => idx !== i) }));
  const updateCrime = (i, val) => { const c = [...form.crimes]; c[i] = val; updateField('crimes', c); };
  const addDetail = () => setForm(prev => ({ ...prev, additional_details: [...prev.additional_details, { key: '', value: '' }] }));
  const removeDetail = (i) => setForm(prev => ({ ...prev, additional_details: prev.additional_details.filter((_, idx) => idx !== i) }));
  const updateDetail = (i, field, val) => { const d = [...form.additional_details]; d[i][field] = val; updateField('additional_details', d); };

  // Handle live camera for photo capture and video scan
  useEffect(() => {
    if (step === 2 && !form.main_photo) {
      startCamera();
    } else if (step === 3 && !captureResult) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
      clearInterval(scanIntervalRef.current);
      clearInterval(countdownRef.current);
    };
  }, [step, form.main_photo, captureResult]);

  const startCamera = async () => {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 800 }, height: { ideal: 600 } } });
      setStream(mediaStream);
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
      }
    } catch (err) {
      toast.error('Could not access camera. Please allow camera permissions.');
    }
  };

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8); // Compress immediately
    updateField('main_photo', dataUrl.split(',')[1]);
    stopCamera();
  };

  const retakePhoto = () => {
    updateField('main_photo', '');
  };

  const handleSaveInfo = async () => {
    if (!form.name.trim()) { toast.error('Name is required'); return; }
    if (!form.main_photo) { toast.error('Main photo is required'); return; }
    
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        crimes: form.crimes.filter(c => c.trim()),
        contact_details: form.contact_details,
        date_of_entry: form.date_of_entry,
        date_of_exit: form.exitUnknown ? 'Unknown' : form.date_of_exit,
        status: form.status,
        main_photo: form.main_photo,
        additional_details: Object.fromEntries(form.additional_details.filter(d => d.key.trim()).map(d => [d.key, d.value]))
      };
      const { data } = await criminalsAPI.create(payload);
      setCriminalId(data.id);
      toast.success('Criminal info saved! Proceed to face capture.');
      setStep(3);
    } catch (err) { 
      toast.error(err.response?.data?.error || 'Failed to save'); 
    } finally { 
      setSaving(false); 
    }
  };

  const start15sScan = () => {
    if (!videoRef.current || !canvasRef.current) return;
    setCapturing(true);
    setScanTimer(15);
    setScanInstruction('Look Straight');
    framesRef.current = [];
    
    countdownRef.current = setInterval(() => {
      setScanTimer(prev => {
        const next = prev - 1;
        if (next <= 0) {
          clearInterval(countdownRef.current);
          clearInterval(scanIntervalRef.current);
          finishScanAndUpload();
          return 0;
        }
        // Directional prompts every 3s
        if (next > 12) setScanInstruction('Look Straight');
        else if (next > 9) setScanInstruction('Turn Slightly Left');
        else if (next > 6) setScanInstruction('Turn Slightly Right');
        else if (next > 3) setScanInstruction('Look Up');
        else setScanInstruction('Look Down');
        return next;
      });
    }, 1000);

    // Capture at 5 FPS
    scanIntervalRef.current = setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.videoWidth === 0) return;
      canvas.width = 480; 
      canvas.height = (480 / video.videoWidth) * video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.6); 
      framesRef.current.push(dataUrl.split(',')[1]);
    }, 200); 
  };

  const finishScanAndUpload = async () => {
    setScanInstruction('Uploading and analyzing frames...');
    try {
      const { data } = await criminalsAPI.processFrames(criminalId, { frames: framesRef.current });
      setCaptureResult(data);
      if (data.success) toast.success(`Extracted ${data.encoding_count} face encodings successfully!`);
      else toast.error(data.message);
    } catch (err) {
      setCaptureResult({ success: false, message: err.response?.data?.message || 'Failed to process video frames.' });
      toast.error('Face capture failed');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header">
          <h2>Register Criminal</h2>
          <p>Step {step} of 3 — {step === 1 ? 'Criminal Details' : step === 2 ? 'Live Photo Capture' : 'Guided Face AI Scan'}</p>
        </div>

        {/* Step Progress */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '28px' }}>
          {[1, 2, 3].map(s => (
            <div key={s} style={{ flex: 1, height: '4px', borderRadius: '2px', background: s <= step ? 'var(--accent)' : 'var(--border)', transition: 'all 0.3s' }} />
          ))}
        </div>

        <div className="card" style={{ maxWidth: '800px' }}>
          {step === 1 && (
            <>
              <div className="form-group"><label className="form-label">Full Name *</label><input className="form-input" value={form.name} onChange={e => updateField('name', e.target.value)} placeholder="Enter criminal's full name" /></div>

              <div className="form-group">
                <label className="form-label">Crimes</label>
                {form.crimes.map((c, i) => (
                  <div key={i} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                    <input className="form-input" value={c} onChange={e => updateCrime(i, e.target.value)} placeholder={`Crime ${i + 1}`} />
                    {form.crimes.length > 1 && <button className="btn btn-danger btn-sm" onClick={() => removeCrime(i)}><HiOutlineTrash /></button>}
                  </div>
                ))}
                <button className="btn btn-outline btn-sm" onClick={addCrime}><HiOutlinePlus /> Add Crime</button>
              </div>

              <div className="grid-2">
                <div className="form-group"><label className="form-label">Phone</label><input className="form-input" value={form.contact_details.phone} onChange={e => updateField('contact_details', {...form.contact_details, phone: e.target.value})} /></div>
                <div className="form-group"><label className="form-label">Email</label><input className="form-input" value={form.contact_details.email} onChange={e => updateField('contact_details', {...form.contact_details, email: e.target.value})} /></div>
              </div>
              <div className="form-group"><label className="form-label">Address</label><input className="form-input" value={form.contact_details.address} onChange={e => updateField('contact_details', {...form.contact_details, address: e.target.value})} /></div>

              <div className="grid-2">
                <div className="form-group"><label className="form-label">Date of Entry</label><input className="form-input" type="date" value={form.date_of_entry} onChange={e => updateField('date_of_entry', e.target.value)} /></div>
                <div className="form-group">
                  <label className="form-label">Date of Exit</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <label style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={form.exitUnknown} onChange={e => updateField('exitUnknown', e.target.checked)} /> Unknown
                    </label>
                    {!form.exitUnknown && <input className="form-input" type="date" value={form.date_of_exit} onChange={e => updateField('date_of_exit', e.target.value)} />}
                  </div>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Status</label>
                <select className="form-select" value={form.status} onChange={e => updateField('status', e.target.value)}>
                  <option value="in_jail">In Jail</option><option value="released">Released</option>
                  <option value="bail">Bail</option><option value="escaped">Escaped</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Additional Details</label>
                {form.additional_details.map((d, i) => (
                  <div key={i} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                    <input className="form-input" placeholder="Key" value={d.key} onChange={e => updateDetail(i, 'key', e.target.value)} />
                    <input className="form-input" placeholder="Value" value={d.value} onChange={e => updateDetail(i, 'value', e.target.value)} />
                    <button className="btn btn-danger btn-sm" onClick={() => removeDetail(i)}><HiOutlineTrash /></button>
                  </div>
                ))}
                <button className="btn btn-outline btn-sm" onClick={addDetail}><HiOutlinePlus /> Add Detail</button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '20px' }}>
                <button className="btn btn-primary" onClick={() => setStep(2)}>Next: Capture Photo →</button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="form-group">
                <label className="form-label" style={{ marginBottom: '16px' }}>Take Profile Photo (Clear face image)</label>
                
                {!form.main_photo ? (
                  <div style={{ textAlign: 'center', background: '#1e293b', borderRadius: '12px', padding: '16px', border: '1px solid var(--border)' }}>
                    <video 
                      ref={videoRef} 
                      autoPlay 
                      playsInline 
                      muted 
                      style={{ width: '100%', maxWidth: '640px', borderRadius: '8px', backgroundColor: '#111', minHeight: '300px' }} 
                    />
                    <div style={{ marginTop: '20px' }}>
                      <button className="btn btn-success btn-lg" onClick={capturePhoto}>
                        <HiOutlineCamera /> Snap Photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '16px', border: '1px solid var(--border)', borderRadius: '12px', background: 'var(--bg-secondary)' }}>
                    <img 
                      src={`data:image/jpeg;base64,${form.main_photo}`} 
                      alt="Captured Preview" 
                      style={{ maxWidth: '100%', maxHeight: '400px', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.5)' }} 
                    />
                    <div style={{ marginTop: '20px' }}>
                      <button className="btn btn-outline" onClick={retakePhoto}>📸 Retake Photo</button>
                    </div>
                  </div>
                )}
                <canvas ref={canvasRef} style={{ display: 'none' }} />
              </div>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '30px' }}>
                <button className="btn btn-outline" onClick={() => { stopCamera(); setStep(1); }}>← Back</button>
                <button className="btn btn-primary" onClick={handleSaveInfo} disabled={saving || !form.main_photo}>
                  {saving ? <><span className="spinner" /> Saving...</> : 'Save & Proceed to Guided Scan →'}
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div style={{ textAlign: 'center', padding: '20px 0' }}>
                <HiOutlineVideoCamera style={{ fontSize: '48px', color: 'var(--accent)', marginBottom: '16px' }} />
                <h3>15-Second Guided AI Scan</h3>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '20px' }}>
                  Please follow the on-screen prompts. We will record 15 seconds of video from different angles to build a robust recognition model.
                </p>
                
                {/* Video Preview during scan */}
                {!captureResult && (
                  <div style={{ position: 'relative', margin: '0 auto 20px', maxWidth: '640px', borderRadius: '12px', overflow: 'hidden', border: `2px solid ${capturing ? 'var(--accent)' : 'var(--border)'}` }}>
                    <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', display: 'block', backgroundColor: '#000', minHeight: '300px' }} />
                    <canvas ref={canvasRef} style={{ display: 'none' }} />
                    
                    {capturing && (
                      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)', color: '#fff' }}>
                        <div style={{ fontSize: '48px', fontWeight: 'bold', textShadow: '0 2px 10px rgba(0,0,0,0.5)' }}>{scanTimer}s</div>
                        <div style={{ fontSize: '24px', fontWeight: '600', marginTop: '10px', textTransform: 'uppercase', letterSpacing: '1px', textShadow: '0 2px 10px rgba(0,0,0,0.5)' }}>
                          {scanInstruction}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                
                {captureResult && (
                  <div style={{ padding: '16px', borderRadius: '12px', marginBottom: '20px', background: captureResult.success ? 'var(--success-glow)' : 'var(--danger-glow)', border: `1px solid ${captureResult.success ? 'var(--success)' : 'var(--danger)'}44` }}>
                    <p style={{ color: captureResult.success ? 'var(--success)' : 'var(--danger)', fontWeight: 600 }}>{captureResult.message}</p>
                    {captureResult.encoding_count !== undefined && <p style={{ fontSize: '13px', marginTop: '4px', color: 'var(--text-secondary)' }}>Valid Encodings: {captureResult.encoding_count}</p>}
                  </div>
                )}
                
                {!captureResult && (
                  <button className="btn btn-primary btn-lg" onClick={start15sScan} disabled={capturing}>
                    {capturing ? <><span className="spinner" /> Recording...</> : <><HiOutlineVideoCamera /> Start 15s Scan</>}
                  </button>
                )}
                
                {captureResult?.success && (
                  <div style={{ marginTop: '20px' }}>
                    <button className="btn btn-success btn-lg" onClick={() => navigate('/officer/criminals')}>✅ Scan Complete — View Database</button>
                  </div>
                )}
                {!captureResult?.success && captureResult && (
                  <div style={{ marginTop: '20px' }}>
                    <button className="btn btn-outline" onClick={() => navigate('/officer/criminals')}>Skip this step for now</button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
