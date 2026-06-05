import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { authAPI } from '../services/api';
import { HiOutlineMail, HiOutlineLockClosed } from 'react-icons/hi';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  // If user is already logged in, redirect to their dashboard
  useEffect(() => {
    const token = localStorage.getItem('cw_token');
    const user = JSON.parse(localStorage.getItem('cw_user') || 'null');
    if (token && user) {
      if (user.email === 'mobile@gmail.com') {
        navigate('/mobile-node', { replace: true });
      } else if (user.role === 'cloak_maintainer' || user.role === 'pod_maintainer') {
        navigate('/cloak', { replace: true });
      } else {
        navigate(user.role === 'admin' ? '/admin' : '/officer', { replace: true });
      }
    }
  }, [navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await authAPI.login({ email, password });
      localStorage.setItem('cw_token', data.token);
      localStorage.setItem('cw_user', JSON.stringify(data.user));
      if (data.user.email === 'mobile@gmail.com') {
        navigate('/mobile-node');
      } else if (data.user.role === 'cloak_maintainer' || data.user.role === 'pod_maintainer') {
        navigate('/cloak');
      } else {
        navigate(data.user.role === 'admin' ? '/admin' : '/officer');
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">
          <div style={{ fontSize: '48px', marginBottom: '12px' }}>🛡️</div>
          <h1>Smart City</h1>
          <p>Smart City Surveillance & Face Recognition System</p>
        </div>
        {error && <div style={{ background: 'var(--danger-glow)', color: 'var(--danger)', padding: '10px 16px', borderRadius: '8px', fontSize: '13px', marginBottom: '16px', border: '1px solid var(--danger)44' }}>{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Email Address</label>
            <div style={{ position: 'relative' }}>
              <HiOutlineMail style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: '18px' }} />
              <input id="login-email" className="form-input" style={{ paddingLeft: '40px' }} type="email" placeholder="admin@criminalwatch.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <div style={{ position: 'relative' }}>
              <HiOutlineLockClosed style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: '18px' }} />
              <input id="login-password" className="form-input" style={{ paddingLeft: '40px' }} type="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          </div>
          <button id="login-submit" className="btn btn-primary btn-lg" style={{ width: '100%', justifyContent: 'center', marginTop: '8px' }} disabled={loading}>
            {loading ? <span className="spinner" /> : 'Sign In'}
          </button>
        </form>
        <p style={{ textAlign: 'center', marginTop: '20px', fontSize: '12px', color: 'var(--text-muted)' }}>Default: admin@criminalwatch.com / admin123</p>
      </div>
    </div>
  );
}
