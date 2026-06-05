import { useEffect, useState, useCallback, useRef } from 'react';
import { toast } from 'react-toastify';

/* ── QR helper ─────────────────────────────────────────────────── */
const qrUrl = (value, size = 80) =>
  `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=6&data=${encodeURIComponent(value)}`;

/* ── Horizontal scrollbar table wrapper ───────────────────────── */
function ScrollableTable({ children }) {
  return (
    <div className="device-scroll-wrap">
      <style>{`
        .device-scroll-wrap {
          position: relative;
          border-radius: 10px;
          overflow: hidden;
          border: 1px solid var(--border, #2a2f45);
          background: var(--bg-card, #1e2230);
        }
        .device-scroll-inner {
          overflow-x: auto;
          overflow-y: visible;
          scroll-behavior: smooth;
          -webkit-overflow-scrolling: touch;
        }
        .device-scroll-inner::-webkit-scrollbar {
          height: 7px;
        }
        .device-scroll-inner::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.02);
          border-radius: 0 0 8px 8px;
        }
        .device-scroll-inner::-webkit-scrollbar-thumb {
          background: #cbd5e1;
          border-radius: 99px;
          min-width: 80px;
        }
        .device-scroll-inner::-webkit-scrollbar-thumb:hover {
          background: #94a3b8;
        }
        /* Firefox */
        .device-scroll-inner {
          scrollbar-width: thin;
          scrollbar-color: #cbd5e1 transparent;
        }
      `}</style>

      <div className="device-scroll-inner">
        {children}
      </div>
    </div>
  );
}

/* ── 3-QR cell ─────────────────────────────────────────────────── */
function ThreeQRCell({ device }) {
  const [active, setActive] = useState(null); // null | 'code16' | 'code13' | 'url'
  const entries = [
    { key: 'code16', label: '16-digit', value: device.device_code },
    { key: 'code13', label: '13-digit', value: device.sim_code },
    { key: 'url',    label: 'URL',      value: device.link },
  ];
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
      {entries.map(({ key, label, value }) => (
        <div key={key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}
          onMouseEnter={() => setActive(key)} onMouseLeave={() => setActive(null)}>
          <div style={{
            border: `2px solid ${active === key ? 'var(--accent)' : 'var(--border)'}`,
            borderRadius: 6,
            padding: 2,
            background: '#fff',
            transition: 'border-color 0.2s, box-shadow 0.2s',
            boxShadow: active === key ? '0 0 8px rgba(6,182,212,0.35)' : 'none',
          }}>
            <img
              src={qrUrl(value, 54)}
              alt={`${label} QR`}
              style={{ width: 54, height: 54, display: 'block', borderRadius: 4 }}
            />
          </div>
          <span style={{
            fontSize: 9,
            fontWeight: 700,
            color: active === key ? 'var(--accent)' : 'var(--text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.4px',
            transition: 'color 0.2s',
          }}>{label}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Main component ─────────────────────────────────────────────── */
export default function DeviceProvisioningPanel({ apiService, title, itemLabel }) {
  const [devices, setDevices]       = useState([]);
  const [count, setCount]           = useState(1);
  const [solenoidLock, setSolenoidLock] = useState(0);
  const [loading, setLoading]       = useState(true);
  const [creating, setCreating]     = useState(false);
  const [updatingId, setUpdatingId] = useState(null);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiService.getDevices();
      setDevices(res.data);
    } catch {
      toast.error(`Failed to load ${itemLabel} devices`);
    } finally {
      setLoading(false);
    }
  }, [apiService, itemLabel]);

  useEffect(() => { loadDevices(); }, [loadDevices]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const parsedCount = parseInt(count, 10);
    if (!parsedCount || parsedCount < 1) { toast.error('Enter at least 1 device'); return; }
    setCreating(true);
    try {
      const res = await apiService.createDevices({
        count: parsedCount,
        solenoid_lock: parseInt(solenoidLock, 10),
      });
      toast.success(res.data.message || `${parsedCount} device(s) created`);
      setCount(1);
      setDevices(cur => [...(res.data.devices || []), ...cur]);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create devices');
    } finally {
      setCreating(false);
    }
  };

  const copy = async (value, label) => {
    try { await navigator.clipboard.writeText(value); toast.success(`${label} copied`); }
    catch { toast.error('Copy failed'); }
  };

  const handleStatusChange = async (device, status) => {
    setUpdatingId(device.id);
    try {
      const res = await apiService.updateDeviceStatus(device.id, status);
      setDevices(cur => cur.map(d => d.id === device.id ? res.data.device : d));
      toast.success(`${itemLabel} device ${status}`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update device');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <h3 style={{ marginBottom: 4 }}>{title}</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0 }}>
            ESP32-S3 device credentials for solenoid-controlled {itemLabel}s.
            Each device has 3 unique QR codes: 16-digit code, 13-digit SIM code, and URL.
          </p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={loadDevices}>Refresh</button>
      </div>

      {/* Create form */}
      <form onSubmit={handleCreate} style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(160px,1fr) minmax(160px,1fr) auto',
        gap: 12, alignItems: 'end', marginBottom: 16,
      }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Devices to Create</label>
          <input className="form-input" type="number" min={1} max={10000}
            value={count} onChange={e => setCount(e.target.value)} required />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Solenoid Lock Condition</label>
          <select className="form-input" value={solenoidLock} onChange={e => setSolenoidLock(e.target.value)}>
            <option value={0}>0 — Unlocked / Open signal</option>
            <option value={1}>1 — Locked / Close signal</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary" disabled={creating}>
          {creating ? 'Creating…' : '+ Add Device'}
        </button>
      </form>

      {/* Table */}
      {loading ? (
        <div className="loading-screen" style={{ minHeight: 160 }}><div className="spinner" /></div>
      ) : devices.length === 0 ? (
        <div className="empty-state"><div className="empty-icon">QR</div><p>No devices created yet</p></div>
      ) : (
        <ScrollableTable>
          <table className="data-table device-table" style={{ minWidth: 1300 }}>
            <thead>
              <tr>
                <th>S.No</th>
                <th>Timestamp</th>
                <th>QR Codes</th>
                <th>Device Code (16-digit)</th>
                <th>SIM Code (13-digit)</th>
                <th>Solenoid</th>
                <th>Status</th>
                <th>Device URL</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((device, index) => (
                <tr key={device.id}>
                  <td style={{ fontWeight: 800 }}>{index + 1}</td>
                  <td style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 140 }}>
                    {device.created_at ? new Date(device.created_at).toLocaleString() : '-'}
                  </td>

                  {/* 3 QR codes */}
                  <td style={{ minWidth: 200 }}>
                    <ThreeQRCell device={device} />
                  </td>

                  {/* 16-digit device code */}
                  <td>
                    <button type="button" onClick={() => copy(device.device_code, '16-digit Device code')}
                      className="code-copy-btn" title="Click to copy 16-digit code">
                      {device.device_code}
                    </button>
                  </td>

                  {/* 13-digit SIM code */}
                  <td>
                    <button type="button" onClick={() => copy(device.sim_code, '13-digit SIM code')}
                      className="code-copy-btn subtle" title="Click to copy 13-digit SIM code">
                      {device.sim_code}
                    </button>
                  </td>

                  <td>
                    <span className={`badge ${device.solenoid_lock ? 'badge-inactive' : 'badge-active'}`}>
                      {device.solenoid_lock}
                    </span>
                  </td>

                  <td>
                    <span className={`badge ${device.status === 'active' ? 'badge-active' : device.status === 'inactive' ? 'badge-inactive' : ''}`}>
                      {device.status || 'created'}
                    </span>
                  </td>

                  {/* URL */}
                  <td style={{ minWidth: 260 }}>
                    <button type="button" onClick={() => copy(device.link, 'Device URL')}
                      className="device-link-btn" title="Click to copy URL">
                      {device.link}
                    </button>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-success btn-sm"
                        disabled={updatingId === device.id || device.status === 'active'}
                        onClick={() => handleStatusChange(device, 'active')}>
                        Activate
                      </button>
                      <button type="button" className="btn btn-danger btn-sm"
                        disabled={updatingId === device.id || device.status === 'inactive'}
                        onClick={() => handleStatusChange(device, 'inactive')}>
                        Inactivate
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
      )}
    </div>
  );
}
