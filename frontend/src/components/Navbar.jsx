import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  HiOutlineShieldCheck, HiOutlineUsers, HiOutlineCamera, HiOutlineBell, HiOutlineUserAdd,
  HiOutlineClipboardList, HiOutlineHome, HiOutlineCog, HiOutlineLogout, HiOutlineEye,
  HiOutlinePencil, HiOutlineVideoCamera, HiOutlineArchive, HiOutlineKey,
  HiOutlineMoon, HiOutlineSun, HiOutlineMap
} from 'react-icons/hi';
import { useTheme } from '../context/ThemeContext';


const adminLinks = [
  { to: '/admin',                   icon: <HiOutlineHome />,        label: 'Home Dashboard' },
  { to: '/admin/map',               icon: <HiOutlineMap />,         label: 'Operational Map' },
  { to: '/admin/criminals',         icon: <HiOutlineUsers />,       label: 'Criminal Control' },
  { to: '/admin/missing-persons',   icon: <HiOutlineUsers />,       label: 'Missing Persons' },
  { to: '/admin/camera-monitor',    icon: <HiOutlineCamera />,      label: 'Monitoring Center' },
  { to: '/admin/locker-room',       icon: <HiOutlineArchive />,     label: 'Locker Room' },
  { to: '/admin/pods-control',      icon: <HiOutlineKey />,         label: 'Pods Control' },
  { to: '/admin/sightings',         icon: <HiOutlineEye />,         label: 'Audit Logs' },
  { to: '/admin/database',          icon: <HiOutlineClipboardList />, label: 'Database Manager' },
];

const officerLinks = [
  { to: '/officer',                   icon: <HiOutlineHome />,          label: 'Dashboard' },
  { to: '/officer/missing-persons',   icon: <HiOutlineUsers />,         label: 'Missing Persons' },
  { to: '/officer/register-missing',  icon: <HiOutlineUserAdd />,       label: 'Register Missing' },
  { to: '/officer/register-criminal', icon: <HiOutlineUserAdd />,       label: 'Register Criminal' },
  { to: '/officer/update-status',     icon: <HiOutlinePencil />,        label: 'Update Status' },
  { to: '/officer/criminals',         icon: <HiOutlineUsers />,         label: 'Criminals List' },
  { to: '/officer/camera-monitor',    icon: <HiOutlineCamera />,        label: 'Camera Monitor' },
  { to: '/officer/sightings',         icon: <HiOutlineEye />,           label: 'Sightings Log' },
  { to: '/officer/cameras',           icon: <HiOutlineCog />,           label: 'Manage Cameras' },
];

const cloakLinks = [
  { to: '/cloak', icon: <HiOutlineArchive />, label: 'Locker Dashboard' },
];

export default function Navbar() {
  const location = useLocation();
  const navigate  = useNavigate();
  const user      = JSON.parse(localStorage.getItem('cw_user') || '{}');
  const role      = user.role;
  const { theme, toggleTheme } = useTheme();

  const handleLogout = () => {
    localStorage.removeItem('cw_token');
    localStorage.removeItem('cw_user');
    navigate('/login');
  };

  const isActive = (to) =>
    location.pathname === to || (to !== '/admin' && to !== '/officer' && to !== '/cloak' && location.pathname.startsWith(to));

  let links = [];
  let sectionTitle = 'Panel';

  if (role === 'admin') {
    links        = adminLinks;
    sectionTitle = 'Admin Panel';
  } else if (role === 'cloak_maintainer' || role === 'pod_maintainer') {
    links        = cloakLinks;
    sectionTitle = role === 'pod_maintainer' ? 'Pod Control' : 'Locker Room';
  } else {
    links        = officerLinks;
    sectionTitle = 'Officer Panel';
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <div className="logo-icon">
          {role === 'cloak_maintainer' || role === 'pod_maintainer' ? '🗄️' : '🛡️'}
        </div>
        <h1>{role === 'pod_maintainer' ? 'PodRoom' : role === 'cloak_maintainer' ? 'LockerRoom' : 'Smart City'}</h1>
      </div>

      <nav className="sidebar-nav">
        <div className="nav-section">
          <div className="nav-section-title">{sectionTitle}</div>
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={`nav-link ${isActive(link.to) ? 'active' : ''}`}
            >
              <span className="nav-icon">{link.icon}</span>
              <span>{link.label}</span>
            </Link>
          ))}
        </div>
      </nav>

      <div className="sidebar-footer">
        <div className="user-avatar">{(user.name || 'U')[0]}</div>
        <div className="user-info">
          <div className="user-name">{user.name || 'User'}</div>
          <div className="user-role">
            {role === 'cloak_maintainer' ? 'Locker Maintainer' : role === 'pod_maintainer' ? 'Pod Maintainer' : role || 'unknown'}
          </div>
        </div>
        <button
          className="theme-toggle-btn"
          onClick={toggleTheme}
          title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
        >
          {theme === 'light' ? <HiOutlineMoon /> : <HiOutlineSun />}
        </button>
        <button className="logout-btn" onClick={handleLogout} title="Logout">
          <HiOutlineLogout />
        </button>
      </div>
    </aside>
  );
}
