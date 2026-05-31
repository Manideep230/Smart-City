import axios from 'axios';

let apiURL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
if (apiURL && !apiURL.startsWith('http://') && !apiURL.startsWith('https://')) {
  apiURL = `https://${apiURL}`;
}
const API_BASE = `${apiURL}/api`;

const api = axios.create({ baseURL: API_BASE });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('cw_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('cw_token');
      localStorage.removeItem('cw_user');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export const authAPI = {
  login: (data) => api.post('/auth/login', data),
  getMe: () => api.get('/auth/me'),
  register: (data) => api.post('/auth/register', data),
  getUsers: (role) => api.get('/auth/users', { params: { role } }),
  updateUser: (id, data) => api.put(`/auth/users/${id}`, data),
};

export const criminalsAPI = {
  getAll: (filters) => api.get('/criminals/', { params: filters }),
  getById: (id) => api.get(`/criminals/${id}`),
  create: (data) => api.post('/criminals/', data),
  delete: (id) => api.post(`/criminals/${id}`),
  captureFace: (id, data) => api.post(`/criminals/${id}/capture-face`, data),
  processFrames: (id, data) => api.post(`/criminals/${id}/process-frames`, data),
  updateStatus: (id, data) => api.put(`/criminals/${id}/status`, data),
  search: (q) => api.get('/criminals/search', { params: { q } }),
  getStats: () => api.get('/criminals/stats'),
};

export const sightingsAPI = {
  getAll: (filters) => api.get('/sightings/', { params: filters }),
  getById: (id) => api.get(`/sightings/${id}`),
  getStats: () => api.get('/sightings/stats'),
  getRecent: (limit) => api.get('/sightings/recent', { params: { limit } }),
};

export const camerasAPI = {
  getAll: () => api.get('/cameras/'),
  create: (data) => api.post('/cameras/', data),
  update: (id, data) => api.put(`/cameras/${id}`, data),
  delete: (id) => api.delete(`/cameras/${id}`),
  startMonitor: (id) => api.post(`/cameras/${id}/start-monitor`),
  stopMonitor: (id) => api.post(`/cameras/${id}/stop-monitor`),
  getFeedUrl: (id) => `${API_BASE}/cameras/${id}/feed`,
};

export const mapAPI = {
  getLiveState: () => api.get('/map/live-state'),
};

export const officerAPI = {
  updateLocation: (lat, lng) => api.post('/officer/location', { lat, lng }),
  arrived: (sighting_id) => api.post('/officer/arrived', { sighting_id }),
  getNavigation: (token) => api.get(`/officer/navigation/${token}`),
};

export const settingsAPI = {
  get: () => api.get('/settings/'),
  update: (data) => api.put('/settings/config', data),
};

export const mobileCameraAPI = {
   startSession: (data) => api.post('/mobile-camera/session', data),
   stopSession: (camera_id) => api.post('/mobile-camera/stop', { camera_id }),
 };
export const adminAPI = {
  getDashboardData: () => api.get('/admin/dashboard'),
};

export const cloakAPI = {
  // Maintainer mgmt (admin)
  getMaintainers:      ()           => api.get('/cloak/maintainers'),
  createMaintainer:    (data)       => api.post('/cloak/maintainers', data),
  updateMaintainer:    (id, data)   => api.put(`/cloak/maintainers/${id}`, data),
  deleteMaintainer:    (id)         => api.delete(`/cloak/maintainers/${id}`),
  // Lockers
  getLockers:          ()           => api.get('/cloak/lockers'),
  setLockerStatus:     (id, data)   => api.put(`/cloak/lockers/${id}/status`, data),
  // Stats
  getStats:            ()           => api.get('/cloak/stats'),
  // Sessions
  createSession:       (data)       => api.post('/cloak/sessions', data),
  listSessions:        (status)     => api.get('/cloak/sessions', { params: { status } }),
  getSession:          (id)         => api.get(`/cloak/sessions/${id}`),
  enrollFace:          (id, frames) => api.post(`/cloak/sessions/${id}/enroll-face`, { frames }),
  verifyFace:          (id, frames) => api.post(`/cloak/sessions/${id}/verify-face`, { frames }),
  openLocker:          (id)         => api.post(`/cloak/sessions/${id}/open-locker`),
  completeRetrieval:   (id, data)   => api.post(`/cloak/sessions/${id}/complete`, data),
  cancelSession:       (id, data)   => api.post(`/cloak/sessions/${id}/cancel`, data),
  // Audit
  getAuditLog:         (params)     => api.get('/cloak/audit-log', { params }),
};

export default api;
