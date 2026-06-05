import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { criminalsAPI } from '../services/api';
import Navbar from '../components/Navbar';
import { toast } from 'react-toastify';
import { HiOutlinePlus, HiOutlineTrash, HiOutlineCamera, HiOutlineVideoCamera } from 'react-icons/hi';

export default function RegisterMissingPerson() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captureResult, setCaptureResult] = useState(null);
  const [criminalId, setCriminalId] = useState(null);
  const user = JSON.parse(localStorage.getItem('cw_user') || '{}');
  const role = user.role;
  const listPath = role === 'admin' ? '/admin/missing-persons' : '/officer/missing-persons';
  
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [stream, setStream] = useState(null);

  // 15s Scan state
  const [scanTimer, setScanTimer] = useState(15);
  const [scanInstruction, setScanInstruction] = useState('Position yourself clearly');
  const framesRef = useRef([]);
  const scanIntervalRef = useRef(null);
  const countdownRef = useRef(null);
  const [photoMode, setPhotoMode] = useState('capture'); // 'capture' or 'upload'

  const [form, setForm] = useState({
    name: '',
    age: '',
    phone: '',
    main_photo: ''
  });

  const updateField = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  // Handle live camera for photo capture and video scan
  useEffect(() => {
    if (step === 2 && !form.main_photo && photoMode === 'capture') {
      startCamera();
    } else if (step === 3 && !captureResult && photoMode === 'capture') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
      clearInterval(scanIntervalRef.current);
      clearInterval(countdownRef.current);
    };
  }, [step, form.main_photo, captureResult, photoMode]);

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
    if (!form.age) { toast.error('Age is required'); return; }
    if (!form.phone.trim()) { toast.error('Mobile number is required'); return; }
    if (!form.main_photo) { toast.error('Main photo is required'); return; }
    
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
      toast.success('Missing Person registered successfully!');
      navigate(listPath);
    } catch (err) { 
      toast.error(err.response?.data?.error || 'Failed to save'); 
    } finally { 
      setSaving(false); 
    }
  };

  return (
    <div className="app-layout">
      <Navbar />
      <main className="main-content">
        <div className="page-header">
          <h2>Register Missing Person</h2>
          <p>Step {step} of 2 — {step === 1 ? 'Missing Person Details' : 'Live Photo Capture'}</p>
        </div>

        {/* Step Progress */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '28px' }}>
          {[1, 2].map(s => (
            <div key={s} style={{ flex: 1, height: '4px', borderRadius: '2px', background: s <= step ? 'var(--accent)' : 'var(--border)', transition: 'all 0.3s' }} />
          ))}
        </div>

        <div className="card" style={{ maxWidth: '800px' }}>
          {step === 1 && (
            <>
              <div className="form-group">
                <label className="form-label">Full Name *</label>
                <input 
                  className="form-input" 
                  value={form.name} 
                  onChange={e => updateField('name', e.target.value)} 
                  placeholder="Enter missing person's full name" 
                  required
                />
              </div>

              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">Age *</label>
                  <input 
                    className="form-input" 
                    type="number" 
                    value={form.age} 
                    onChange={e => updateField('age', e.target.value)} 
                    placeholder="Enter age" 
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Mobile Number *</label>
                  <input 
                    className="form-input" 
                    value={form.phone} 
                    onChange={e => updateField('phone', e.target.value)} 
                    placeholder="Enter mobile number" 
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '20px' }}>
                <button className="btn btn-primary" onClick={() => setStep(2)}>Next: Capture Photo →</button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="form-group">
                <label className="form-label" style={{ marginBottom: '16px' }}>Provide Profile Photo (Clear face image)</label>
                
                <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', justifyContent: 'center' }}>
                  <button className={`btn ${photoMode === 'capture' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPhotoMode('capture')}><HiOutlineCamera style={{ marginRight: '6px' }} /> Live Capture</button>
                  <button className={`btn ${photoMode === 'upload' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPhotoMode('upload')}>📁 Upload Photo</button>
                </div>
                
                {photoMode === 'capture' && (
                  !form.main_photo ? (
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
                  )
                )}

                {photoMode === 'upload' && (
                  <div style={{ textAlign: 'center', background: '#1e293b', borderRadius: '12px', padding: '30px', border: '2px dashed var(--border)' }}>
                    {!form.main_photo ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '15px' }}>
                        <p style={{ color: 'var(--text-secondary)' }}>Upload a clear passport-style photo of the individual.</p>
                        <input type="file" accept="image/*" onChange={handlePhotoUpload} style={{ display: 'none' }} id="photo-upload" />
                        <label htmlFor="photo-upload" className="btn btn-primary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          📁 Choose File
                        </label>
                      </div>
                    ) : (
                      <div>
                         <img 
                          src={`data:image/jpeg;base64,${form.main_photo}`} 
                          alt="Uploaded Preview" 
                          style={{ maxWidth: '100%', maxHeight: '400px', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.5)' }} 
                        />
                        <div style={{ marginTop: '20px' }}>
                          <button className="btn btn-outline" onClick={() => updateField('main_photo', '')}>🗑️ Remove Photo</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                
                <canvas ref={canvasRef} style={{ display: 'none' }} />
              </div>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '30px' }}>
                <button className="btn btn-outline" onClick={() => { stopCamera(); setStep(1); }}>← Back</button>
                <button className="btn btn-primary" onClick={handleSaveInfo} disabled={saving || !form.main_photo}>
                  {saving ? <><span className="spinner" /> Saving...</> : 'Complete Registration'}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
