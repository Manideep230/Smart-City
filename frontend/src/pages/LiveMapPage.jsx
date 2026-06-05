import { useState, useEffect } from 'react';
import LiveMap from '../components/LiveMap';
import { adminAPI, settingsAPI } from '../services/api';
import { toast } from 'react-toastify';
import { HiOutlineMap, HiOutlineLocationMarker, HiOutlineBell } from 'react-icons/hi';

export default function LiveMapPage() {
  const [settings, setSettings] = useState({ alert_radius_km: 5.0 });
  const [sightings, setSightings] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const res = await adminAPI.getDashboardData();
      setSettings(res.data.settings || { alert_radius_km: 5.0 });
      setSightings(res.data.sightings || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load map operations data');
    } finally {
      setLoading(false);
    }
  };

  const updateRadius = async (val) => {
    try {
      const newRadius = parseFloat(val);
      await settingsAPI.update({ alert_radius_km: newRadius });
      setSettings(prev => ({ ...prev, alert_radius_km: newRadius }));
      toast.success(`Search perimeter updated: ${newRadius} km`);
    } catch (err) {
      toast.error('Failed to update search perimeter');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '80vh', color: 'var(--text-secondary)' }}>
        <div className="animate-spin" style={{ width: '40px', height: '40px', border: '3px solid var(--border)', borderTopColor: 'var(--accent)', borderRadius: '50%' }}></div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', height: 'calc(100vh - 96px)' }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <h2>Geospatial Operations Map</h2>
        <p>Real-time tactical coordinates tracking matching patrol units and face detections</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: '20px', flex: 1, minHeight: 0 }}>
        {/* Left Side Panel */}
        <div className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px', overflowY: 'auto' }}>
          <div>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <HiOutlineMap style={{ color: 'var(--accent)' }} /> Map Configuration
            </h3>
            <div style={{ background: 'var(--bg-secondary)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <label className="form-label" style={{ fontSize: '11px', marginBottom: '6px' }}>Alert Radius Perimeter</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input 
                  type="number" 
                  className="form-input" 
                  step="0.5"
                  min="0.5"
                  max="100"
                  value={settings.alert_radius_km} 
                  onChange={(e) => setSettings({ ...settings, alert_radius_km: e.target.value })}
                  onBlur={(e) => updateRadius(e.target.value)}
                  style={{ margin: 0, padding: '6px 12px', fontSize: '13px' }}
                />
                <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>KM</span>
              </div>
              <p style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '8px', lineHeight: '1.4' }}>
                Defines the radius around sightings within which officer notifications are dispatched automatically.
              </p>
            </div>
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <HiOutlineLocationMarker style={{ color: 'var(--accent-criminals)' }} /> Recent Sighting Nodes
            </h3>
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', paddingRight: '4px' }}>
              {sightings.length === 0 ? (
                <div style={{ padding: '30px 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: '11px' }}>
                  No coordinate entries recorded.
                </div>
              ) : (
                sightings.map((s, i) => (
                  <div key={s.id || i} style={{
                    padding: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                    borderRadius: '8px', display: 'flex', gap: '8px', fontSize: '11px'
                  }}>
                    <div style={{ fontSize: '16px', color: s.criminal_status === 'missing' ? 'var(--accent-missing)' : 'var(--accent-criminals)' }}>📍</div>
                    <div>
                      <strong style={{ color: 'var(--text-primary)', display: 'block' }}>{s.criminal_name}</strong>
                      <span style={{ color: 'var(--text-secondary)', display: 'block', margin: '2px 0' }}>{s.location || 'Unknown Coordinates'}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px' }}>{new Date(s.timestamp).toLocaleString()}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Map Canvas */}
        <div className="card" style={{ padding: '8px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ flex: 1, borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border)' }}>
            <LiveMap />
          </div>
        </div>
      </div>
    </div>
  );
}
