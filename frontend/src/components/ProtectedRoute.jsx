import { Navigate } from 'react-router-dom';

export default function ProtectedRoute({ children, allowedRoles }) {
  const token = localStorage.getItem('cw_token');
  const user  = JSON.parse(localStorage.getItem('cw_user') || 'null');

  if (!token || !user) return <Navigate to="/login" replace />;

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const fallback =
      user.role === 'admin'            ? '/admin'  :
      user.role === 'cloak_maintainer' || user.role === 'pod_maintainer' ? '/cloak'  : '/officer';
    return <Navigate to={fallback} replace />;
  }
  return children;
}

