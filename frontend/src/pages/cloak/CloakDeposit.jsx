import { useState } from 'react';
import { cloakAPI } from '../../services/api';
import { toast } from 'react-toastify';
import FaceCapture from '../../components/FaceCapture';

const STEPS = ['Register', 'Enroll Face', 'Complete'];

export default function CloakDeposit({ onDone, apiService = cloakAPI, isPods = false }) {
  const [step, setStep]         = useState(0);
  const [form, setForm]         = useState({
    customer_name: '', mobile: '', item_description: '', identity_proof: ''
  });
  const [session, setSession]   = useState(null);
  const [loading, setLoading]   = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  // ── Step 0 — Register customer ─────────────────────────────
  const handleRegister = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiService.createSession(form);
      setSession(res.data.session);
      toast.success(`${isPods ? 'Pod' : 'Locker'} #${res.data.locker_number} reserved for ${form.customer_name}`);
      setStep(1);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create session');
    } finally { setLoading(false); }
  };

  // ── Step 1 — Face enrollment ───────────────────────────────
  const handleFaceEnroll = async (frames) => {
    setEnrolling(true);
    try {
      const res = await apiService.enrollFace(session.id, frames);
      toast.success(res.data.message);
      setSession(prev => ({ ...prev, face_enrolled: true, face_encoding_count: res.data.encoding_count }));
      setStep(2);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Face enrollment failed');
    } finally { setEnrolling(false); }
  };

  // ── Render ─────────────────────────────────────────────────
  return (
    <div className="cloak-workflow-container">
      {/* Step indicator */}
      <div className="cloak-steps">
        {STEPS.map((s, i) => (
          <div key={s} className={`cloak-step ${i === step ? 'active' : i < step ? 'done' : ''}`}>
            <div className="cloak-step-dot">{i < step ? '✓' : i + 1}</div>
            <span>{s}</span>
            {i < STEPS.length - 1 && <div className="cloak-step-line" />}
          </div>
        ))}
      </div>

      {/* Step 0 — Customer registration */}
      {step === 0 && (
        <div className="card animate-in">
          <h3 style={{ marginBottom: 20 }}>📝 Customer Registration</h3>
          <form onSubmit={handleRegister}>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Customer Name *</label>
                <input className="form-input" id="dep-name" placeholder="Full name"
                  value={form.customer_name}
                  onChange={e => setForm({ ...form, customer_name: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">Mobile Number *</label>
                <input className="form-input" id="dep-mobile" placeholder="10-digit mobile"
                  value={form.mobile}
                  onChange={e => setForm({ ...form, mobile: e.target.value })} required />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Item Description *</label>
              <textarea className="form-textarea" id="dep-item" placeholder="Describe what is being stored…"
                value={form.item_description}
                onChange={e => setForm({ ...form, item_description: e.target.value })} required />
            </div>
            <div className="form-group">
              <label className="form-label">Identity Proof (optional)</label>
              <input className="form-input" id="dep-id" placeholder="Aadhaar / PAN / Passport number"
                value={form.identity_proof}
                onChange={e => setForm({ ...form, identity_proof: e.target.value })} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-outline" onClick={onDone}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={loading} id="btn-register-customer">
                {loading ? <span className="spinner" /> : `→ Assign ${isPods ? 'Pod' : 'Locker'}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Step 1 — Face enrollment */}
      {step === 1 && (
        <div className="animate-in">
          <div className="cloak-session-banner">
            🔑 Session: <strong>{session?.session_id}</strong> &nbsp;|&nbsp;
            {isPods ? '📦' : '🗄️'} {isPods ? 'Pod' : 'Locker'}: <strong>#{session?.locker_number}</strong> &nbsp;|&nbsp;
            👤 {session?.customer_name}
          </div>
          {enrolling ? (
            <div className="loading-screen">
              <div className="spinner" style={{ width: 48, height: 48, borderWidth: 4 }} />
              <p>Processing biometric data…</p>
            </div>
          ) : (
            <FaceCapture
              mode="enroll"
              customerName={session?.customer_name}
              onComplete={handleFaceEnroll}
              onCancel={() => setStep(0)}
            />
          )}
        </div>
      )}

      {/* Step 2 — Success */}
      {step === 2 && (
        <div className="card animate-in" style={{ textAlign: 'center', padding: '48px 32px' }}>
          <div style={{ fontSize: 64, marginBottom: 16 }}>🎉</div>
          <h3 style={{ fontSize: 24, marginBottom: 8 }}>Deposit Successful</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: 24 }}>
            Customer has been registered and face enrolled.
          </p>
          <div className="cloak-success-grid">
            <div className="cloak-success-item">
              <span className="cloak-success-label">Session ID</span>
              <span className="cloak-success-val">{session?.session_id}</span>
            </div>
            <div className="cloak-success-item">
              <span className="cloak-success-label">{isPods ? 'Pod' : 'Locker'} Number</span>
              <span className="cloak-success-val" style={{ color: 'var(--accent)', fontWeight: 800, fontSize: 22 }}>
                #{session?.locker_number}
              </span>
            </div>
            <div className="cloak-success-item">
              <span className="cloak-success-label">Customer</span>
              <span className="cloak-success-val">{session?.customer_name}</span>
            </div>
            <div className="cloak-success-item">
              <span className="cloak-success-label">Face Vectors</span>
              <span className="cloak-success-val">{session?.face_encoding_count}</span>
            </div>
          </div>
          <button className="btn btn-primary btn-lg" style={{ marginTop: 24 }} id="btn-deposit-done" onClick={onDone}>
            ✓ Done — Back to Dashboard
          </button>
        </div>
      )}
    </div>
  );
}
