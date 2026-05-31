import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import './index.css';
import { ThemeProvider, useTheme } from './context/ThemeContext';

import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import AdminDashboard from './pages/AdminDashboard';
import OfficerDashboard from './pages/OfficerDashboard';
import RegisterCriminal from './pages/RegisterCriminal';
import UpdateStatus from './pages/UpdateStatus';
import CriminalsList from './pages/CriminalsList';
import CriminalProfile from './pages/CriminalProfile';
import CameraMonitor from './pages/CameraMonitor';
import SightingsLog from './pages/SightingsLog';
import ManageCameras from './pages/ManageCameras';
import NavigationMap from './pages/NavigationMap';
import MobileCamera from './pages/MobileCamera';
import LocationTracker from './components/LocationTracker';
import CloakMaintainerDashboard from './pages/cloak/CloakMaintainerDashboard';
import CloakAdminPanel from './pages/cloak/CloakAdminPanel';

function AppInner() {
  const { theme } = useTheme();
  return (
    <Router>
      <ToastContainer position="top-right" autoClose={4000} theme={theme}
        toastStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)' }} />
      <LocationTracker />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />
        <Route path="/admin/cloak-room" element={<ProtectedRoute allowedRoles={['admin']}><CloakAdminPanel /></ProtectedRoute>} />
        <Route path="/officer" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><OfficerDashboard /></ProtectedRoute>} />
        <Route path="/officer/register-criminal" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><RegisterCriminal /></ProtectedRoute>} />
        <Route path="/officer/update-status" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><UpdateStatus /></ProtectedRoute>} />
        <Route path="/officer/criminals" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><CriminalsList /></ProtectedRoute>} />
        <Route path="/officer/criminals/:id" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><CriminalProfile /></ProtectedRoute>} />
        <Route path="/officer/camera-monitor" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><CameraMonitor /></ProtectedRoute>} />
        <Route path="/officer/sightings" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><SightingsLog /></ProtectedRoute>} />
        <Route path="/officer/cameras" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><ManageCameras /></ProtectedRoute>} />
        <Route path="/officer/navigation/:token" element={<NavigationMap />} />
        <Route path="/cloak" element={<ProtectedRoute allowedRoles={['cloak_maintainer', 'admin']}><CloakMaintainerDashboard /></ProtectedRoute>} />
        <Route path="/mobile-node" element={<ProtectedRoute allowedRoles={['admin', 'policeman']}><MobileCamera /></ProtectedRoute>} />
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Router>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AppInner />
    </ThemeProvider>
  );
}

export default App;
