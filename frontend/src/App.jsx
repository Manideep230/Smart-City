import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import './index.css';
import { ThemeProvider, useTheme } from './context/ThemeContext';

import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import HomeDashboard from './pages/HomeDashboard';
import LiveMapPage from './pages/LiveMapPage';
import CriminalControl from './pages/CriminalControl';
import MissingControl from './pages/MissingControl';
import MonitoringCenter from './pages/MonitoringCenter';
import AuditLogs from './pages/AuditLogs';
import DatabaseManager from './pages/DatabaseManager';
import CloakAdminPanel from './pages/cloak/CloakAdminPanel';
import PodsControl from './pages/cloak/PodsControl';
import CloakMaintainerDashboard from './pages/cloak/CloakMaintainerDashboard';
import NavigationMap from './pages/NavigationMap';

import AppLayout from './components/AppLayout';
import LocationTracker from './components/LocationTracker';

import OfficerDashboard from './pages/OfficerDashboard';
import RegisterCriminal from './pages/RegisterCriminal';
import UpdateStatus from './pages/UpdateStatus';
import CriminalsList from './pages/CriminalsList';
import CriminalProfile from './pages/CriminalProfile';
import RegisterMissingPerson from './pages/RegisterMissingPerson';
import MissingPersonsList from './pages/MissingPersonsList';
import CameraMonitor from './pages/CameraMonitor';
import SightingsLog from './pages/SightingsLog';
import ManageCameras from './pages/ManageCameras';

function AppInner() {
  const { theme } = useTheme();
  return (
    <Router>
      <ToastContainer position="top-right" autoClose={4000} theme={theme}
        toastStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)' }} />
      <LocationTracker />
      <Routes>
        <Route path="/login" element={<Login />} />
        
        {/* Admin Consolidated Routes */}
        <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><HomeDashboard /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/map" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><LiveMapPage /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/criminals" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><CriminalControl /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/criminals/:id" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><CriminalProfile /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/missing-persons" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><MissingControl /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/missing-persons/:id" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><CriminalProfile /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/camera-monitor" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><MonitoringCenter /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/locker-room" element={<ProtectedRoute allowedRoles={['admin']}><CloakAdminPanel /></ProtectedRoute>} />
        <Route path="/admin/pods-control" element={<ProtectedRoute allowedRoles={['admin']}><PodsControl /></ProtectedRoute>} />
        <Route path="/admin/sightings" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><AuditLogs /></AppLayout></ProtectedRoute>} />
        <Route path="/admin/database" element={<ProtectedRoute allowedRoles={['admin']}><AppLayout><DatabaseManager /></AppLayout></ProtectedRoute>} />
        
        {/* Officer Dashboard Routes */}
        <Route path="/officer" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><OfficerDashboard /></ProtectedRoute>} />
        <Route path="/officer/register-criminal" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><RegisterCriminal /></ProtectedRoute>} />
        <Route path="/officer/update-status" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><UpdateStatus /></ProtectedRoute>} />
        <Route path="/officer/criminals" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><CriminalsList /></ProtectedRoute>} />
        <Route path="/officer/criminals/:id" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><CriminalProfile /></ProtectedRoute>} />
        <Route path="/officer/register-missing" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><RegisterMissingPerson /></ProtectedRoute>} />
        <Route path="/officer/missing-persons" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><MissingPersonsList /></ProtectedRoute>} />
        <Route path="/officer/missing-persons/:id" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><CriminalProfile /></ProtectedRoute>} />
        <Route path="/officer/camera-monitor" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><CameraMonitor /></ProtectedRoute>} />
        <Route path="/officer/sightings" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><SightingsLog /></ProtectedRoute>} />
        <Route path="/officer/cameras" element={<ProtectedRoute allowedRoles={['policeman', 'admin']}><ManageCameras /></ProtectedRoute>} />
        <Route path="/officer/navigation/:token" element={<NavigationMap />} />
        
        {/* Cloak Maintainer Route */}
        <Route path="/cloak" element={<ProtectedRoute allowedRoles={['cloak_maintainer', 'pod_maintainer', 'admin']}><CloakMaintainerDashboard /></ProtectedRoute>} />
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
