import { Navigate } from 'react-router-dom';
import { PageLoader } from '../components/ui/Skeleton';
import { useAuth } from '../hooks/useAuth';
import { getHomePathForUser } from '../utils/formatters';

export function ProtectedRoute({ children, allowedRoles, allowPendingVendor = false }) {
  const { user, loading } = useAuth();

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

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getHomePathForUser(user)} replace />;
  }

  if (
    !allowPendingVendor &&
    user.role === 'vendor' &&
    (user.company?.status !== 'active' || user.company?.subscription_status !== 'active')
  ) {
    return <Navigate to={getHomePathForUser(user)} replace />;
  }

  return children;
}
