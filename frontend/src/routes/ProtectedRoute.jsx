import { Navigate, useLocation } from 'react-router-dom';
import { PageLoader } from '../components/ui/Skeleton';
import { useAuth } from '../hooks/useAuth';
import { getHomePathForUser, requiresPasswordSetup } from '../utils/formatters';

export function ProtectedRoute({ children, allowedRoles, allowTempPassword = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F7FF] p-8">
        <PageLoader />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!allowTempPassword && requiresPasswordSetup(user) && !location.pathname.startsWith('/setup-password')) {
    return <Navigate to="/setup-password" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getHomePathForUser(user)} replace />;
  }

  return children;
}
