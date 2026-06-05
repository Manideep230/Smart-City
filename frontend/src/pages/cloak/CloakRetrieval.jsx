import { useState } from 'react';
import { cloakAPI } from '../../services/api';
import { toast } from 'react-toastify';
import FaceCapture from '../../components/FaceCapture';

const STEPS = ['Select Session', 'Verify Face', 'Open & Collect'];

export default function CloakRetrieval({ sessions, onDone, apiService = cloakAPI, isPods = false }) {
  const [step, setStep]       = useState(0);
  const [selected, setSelected] = useState(null);
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifying, setVerifying]       = useState(false);
  const [completing, setCompleting]     = useState(false);
  const [opening, setOpening]           = useState(false);

  const activeSessions = sessions.filter(s =>
    s.status === 'active' || s.status === 'retrieval_pending'
  );

  // ── Step 0 — pick session ──────────────────────────────────
  const handleSelectSession = (s) => {
    setSelected(s);
    setStep(1);
  };

  // ── Step 1 — face verification ─────────────────────────────
  const handleVerify = async (frames) => {
    setVerifying(true);
    try {
      const res = await apiService.verifyFace(selected.id, frames);
      setVerifyResult(res.data);
      if (res.data.matched) {
        toast.success(`✅ Identity verified (${(res.data.confidence * 100).toFixed(1)}%)`);
        setStep(2);
      } else {
        toast.error(res.data.message);
      }
    } catch (err) {
      if (err.response?.status === 429) {
        toast.error('Too many failed attempts. Please contact the maintainer.');
      } else {
        toast.error(err.response?.data?.error || 'Verification error');
      }
    } finally { setVerifying(false); }
  };

  // ── Step 2a — open locker ──────────────────────────────────
  const handleOpenLocker = async () => {
    setOpening(true);
    try {
      await apiService.openLocker(selected.id);
      toast.info(`🔓 ${isPods ? 'Pod' : 'Locker'} #${selected.locker_number} is opening…`);
    } catch (err) {
      toast.error(`Failed to trigger ${isPods ? 'pod' : 'locker'} open`);
    } finally { setOpening(false); }
  };

  // ── Step 2b — confirm collection ──────────────────────────
  const handleComplete = async () => {
    setCompleting(true);
    try {
      await apiService.completeRetrieval(selected.id, { notes: 'Customer collected items' });
      toast.success(`✅ Session completed. ${isPods ? 'Pod' : 'Locker'} released.`);
      onDone();
    } catch (err) {
      toast.error('Failed to complete session');
    } finally { setCompleting(false); }
  };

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

      {/* Step 0 — session selection */}
      {step === 0 && (
        <div className="card animate-in">
          <h3 style={{ marginBottom: 16 }}>🔍 Select Active Session</h3>
          {activeSessions.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">📭</div><p>No active sessions to retrieve</p></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {activeSessions.map(s => (
                <div key={s.id} className="cloak-session-card"
                  id={`session-${s.id}`}
                  onClick={() => handleSelectSession(s)}>
                  <div className="cloak-session-locker">#{s.locker_number}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{s.customer_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      📱 {s.mobile} &nbsp;|&nbsp; 🧳 {s.item_description}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      🕐 {new Date(s.check_in_at).toLocaleString()}
                    </div>
                  </div>
                  <div className="cloak-session-badge" data-status={s.status}>
                    {s.status === 'retrieval_pending' ? '🔄 Pending' : '✅ Active'}
                  </div>
                  <span style={{ color: 'var(--accent)', fontSize: 18 }}>→</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 16, textAlign: 'right' }}>
            <button className="btn btn-outline" onClick={onDone}>Cancel</button>
          </div>
        </div>
      )}

      {/* Step 1 — face verification */}
      {step === 1 && (
        <div className="animate-in">
          <div className="cloak-session-banner">
            {isPods ? '📦' : '🗄️'} {isPods ? 'Pod' : 'Locker'} <strong>#{selected?.locker_number}</strong> &nbsp;|&nbsp;
            👤 <strong>{selected?.customer_name}</strong> &nbsp;|&nbsp;
            🆔 {selected?.session_id}
          </div>
          {verifying ? (
            <div className="loading-screen">
              <div className="spinner" style={{ width: 48, height: 48, borderWidth: 4 }} />
              <p>Verifying identity…</p>
            </div>
          ) : (
            <FaceCapture
              mode="verify"
              customerName={selected?.customer_name}
              onComplete={handleVerify}
              onCancel={() => setStep(0)}
            />
          )}
        </div>
      )}

      {/* Step 2 — open & collect */}
      {step === 2 && (
        <div className="card animate-in" style={{ textAlign: 'center' }}>
          {/* Verification badge */}
          <div className="cloak-verify-badge">
            <div style={{ fontSize: 56 }}>🛡️</div>
            <div style={{ color: '#16a34a', fontSize: 20, fontWeight: 800, marginTop: 8 }}>
              Identity Verified
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>
              Confidence: {((verifyResult?.confidence || 0) * 100).toFixed(1)}%
            </div>
          </div>

          {/* Locker animation */}
          <div className="locker-open-animation">
            <div className="locker-door" id="locker-door-anim">
              <div className="locker-door-inner">
                <div className="locker-number-badge">#{selected?.locker_number}</div>
                <div className="locker-handle" />
              </div>
            </div>
          </div>

          <div className="cloak-success-grid" style={{ marginBottom: 24 }}>
            <div className="cloak-success-item">
              <span className="cloak-success-label">Customer</span>
              <span className="cloak-success-val">{selected?.customer_name}</span>
            </div>
            <div className="cloak-success-item">
              <span className="cloak-success-label">Items</span>
              <span className="cloak-success-val">{selected?.item_description}</span>
            </div>
            <div className="cloak-success-item">
              <span className="cloak-success-label">Checked In</span>
              <span className="cloak-success-val">{new Date(selected?.check_in_at).toLocaleString()}</span>
            </div>
            <div className="cloak-success-item">
              <span className="cloak-success-label">Session ID</span>
              <span className="cloak-success-val">{selected?.session_id}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn btn-outline" id="btn-open-locker" onClick={handleOpenLocker} disabled={opening}>
              {opening ? <span className="spinner" /> : `🔓 Open ${isPods ? 'Pod' : 'Locker'}`}
            </button>
            <button className="btn btn-success btn-lg" id="btn-confirm-collection"
              onClick={handleComplete} disabled={completing}>
              {completing ? <span className="spinner" /> : '✅ Confirm Collection & Release'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
