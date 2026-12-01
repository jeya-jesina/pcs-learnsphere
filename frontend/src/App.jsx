import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'react-hot-toast';
import { PageLoader } from './components/ui/Skeleton';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { getHomePathForUser } from './utils/formatters';

const lazyPage = (importer, name) =>
  lazy(() => importer().then((m) => ({ default: m[name] })));

const LoginPage = lazyPage(() => import('./pages/auth/LoginPage'), 'LoginPage');
const VendorRegisterPage = lazyPage(() => import('./pages/auth/VendorRegisterPage'), 'VendorRegisterPage');
const StudentRegisterPage = lazyPage(() => import('./pages/auth/StudentRegisterPage'), 'StudentRegisterPage');
const ForgotPasswordPage = lazyPage(() => import('./pages/auth/ForgotPasswordPage'), 'ForgotPasswordPage');
const ProfilePage = lazyPage(() => import('./pages/ProfilePage'), 'ProfilePage');

const SuperAdminDashboard = lazyPage(() => import('./dashboards/SuperAdminDashboard'), 'SuperAdminDashboard');
const CompaniesPage = lazyPage(() => import('./pages/superAdmin/CompaniesPage'), 'CompaniesPage');
const TrainerSharingAdminPage = lazyPage(() => import('./pages/superAdmin/TrainerSharingAdminPage'), 'TrainerSharingAdminPage');
const UsersManagementPage = lazyPage(() => import('./pages/superAdmin/UsersManagementPage'), 'UsersManagementPage');
const PlansAdminPage = lazyPage(() => import('./pages/superAdmin/PlansAdminPage'), 'PlansAdminPage');
const PaymentsReportsPage = lazyPage(() => import('./pages/superAdmin/PaymentsReportsPage'), 'PaymentsReportsPage');
const SettingsCategoriesPage = lazyPage(() => import('./pages/superAdmin/SettingsCategoriesPage'), 'SettingsCategoriesPage');

const VendorDashboard = lazyPage(() => import('./dashboards/VendorDashboard'), 'VendorDashboard');
const VendorPendingPage = lazyPage(() => import('./pages/vendor/VendorPendingPage'), 'VendorPendingPage');
const VendorSubscriptionPage = lazyPage(() => import('./pages/vendor/VendorSubscriptionPage'), 'VendorSubscriptionPage');
const VendorCompanyPage = lazyPage(() => import('./pages/vendor/VendorCompanyPage'), 'VendorCompanyPage');
const VendorUsersPage = lazyPage(() => import('./pages/vendor/VendorUsersPage'), 'VendorUsersPage');
const VendorTrainerRequestsPage = lazyPage(() => import('./pages/vendor/VendorTrainerRequestsPage'), 'VendorTrainerRequestsPage');
const VendorReportsPage = lazyPage(() => import('./pages/vendor/VendorReportsPage'), 'VendorReportsPage');

const TrainerDashboard = lazyPage(() => import('./dashboards/TrainerDashboard'), 'TrainerDashboard');
const TrainerCompaniesPage = lazyPage(() => import('./pages/trainer/TrainerCompaniesPage'), 'TrainerCompaniesPage');
const TrainerLiveClassesPage = lazyPage(() => import('./pages/trainer/TrainerLiveClassesPage'), 'TrainerLiveClassesPage');
const TrainerAssignmentsPage = lazyPage(() => import('./pages/trainer/TrainerAssignmentsPage'), 'TrainerAssignmentsPage');
const TrainerQuizzesPage = lazyPage(() => import('./pages/trainer/TrainerQuizzesPage'), 'TrainerQuizzesPage');
const TrainerAvailabilityPage = lazyPage(() => import('./pages/trainer/TrainerAvailabilityPage'), 'TrainerAvailabilityPage');

const StudentDashboard = lazyPage(() => import('./dashboards/StudentDashboard'), 'StudentDashboard');
const StudentCoursesPage = lazyPage(() => import('./pages/student/StudentCoursesPage'), 'StudentCoursesPage');
const StudentCatalogPage = lazyPage(() => import('./pages/student/StudentCatalogPage'), 'StudentCatalogPage');
const StudentLiveClassesPage = lazyPage(() => import('./pages/student/StudentLiveClassesPage'), 'StudentLiveClassesPage');
const StudentAssessmentsPage = lazyPage(() => import('./pages/student/StudentAssessmentsPage'), 'StudentAssessmentsPage');
const StudentCertificatesPage = lazyPage(() => import('./pages/student/StudentCertificatesPage'), 'StudentCertificatesPage');
const StudentPaymentsPage = lazyPage(() => import('./pages/student/StudentPaymentsPage'), 'StudentPaymentsPage');

const CourseManagementPage = lazyPage(() => import('./pages/courses/CourseManagementPage'), 'CourseManagementPage');
const CourseDetailPlayerPage = lazyPage(() => import('./pages/courses/CourseDetailPlayerPage'), 'CourseDetailPlayerPage');

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? getHomePathForUser(user) : '/login'} replace />;
}

function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to={getHomePathForUser(user)} replace />;
  return children;
}

function SuspenseFallback() {
  return (
    <div className="min-h-[60vh] p-6">
      <PageLoader />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <BrowserRouter>
          <Toaster
            position="top-right"
            toastOptions={{
              style: {
                borderRadius: '14px',
                border: '1px solid #E2E7FB',
                color: '#171A35',
                fontSize: '13px',
                fontWeight: 600,
              },
            }}
          />
          <Suspense fallback={<SuspenseFallback />}>
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
              <Route path="/register/vendor" element={<GuestOnly><VendorRegisterPage /></GuestOnly>} />
              <Route path="/register/student" element={<GuestOnly><StudentRegisterPage /></GuestOnly>} />
              <Route path="/forgot-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />

              {/* Pending / Subscription Onboarding Routes for Vendor */}
              <Route
                path="/vendor/pending-approval"
                element={
                  <ProtectedRoute allowedRoles={['vendor']} allowPendingVendor>
                    <VendorPendingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/vendor/subscription"
                element={
                  <ProtectedRoute allowedRoles={['vendor']} allowPendingVendor>
                    <DashboardLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<VendorSubscriptionPage />} />
              </Route>

              {/* Shared Profile Route */}
              <Route
                path="/profile"
                element={
                  <ProtectedRoute allowPendingVendor>
                    <DashboardLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<ProfilePage />} />
              </Route>

              {/* Super Admin Routes */}
              <Route
                path="/super-admin"
                element={
                  <ProtectedRoute allowedRoles={['super_admin']}>
                    <DashboardLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="dashboard" element={<SuperAdminDashboard />} />
                <Route path="companies" element={<CompaniesPage />} />
                <Route path="trainer-sharing" element={<TrainerSharingAdminPage />} />
                <Route path="users" element={<UsersManagementPage />} />
                <Route path="courses" element={<CourseManagementPage />} />
                <Route path="courses/:courseId" element={<CourseDetailPlayerPage />} />
                <Route path="plans" element={<PlansAdminPage />} />
                <Route path="payments" element={<PaymentsReportsPage />} />
                <Route path="settings" element={<SettingsCategoriesPage />} />
              </Route>

              {/* Vendor Routes */}
              <Route
                path="/vendor"
                element={
                  <ProtectedRoute allowedRoles={['vendor']}>
                    <DashboardLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="dashboard" element={<VendorDashboard />} />
                <Route path="company" element={<VendorCompanyPage />} />
                <Route path="users" element={<VendorUsersPage />} />
                <Route path="courses" element={<CourseManagementPage />} />
                <Route path="courses/:courseId" element={<CourseDetailPlayerPage />} />
                <Route path="trainer-requests" element={<VendorTrainerRequestsPage />} />
                <Route path="reports" element={<VendorReportsPage />} />
              </Route>

              {/* Trainer Routes */}
              <Route
                path="/trainer"
                element={
                  <ProtectedRoute allowedRoles={['trainer']}>
                    <DashboardLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="dashboard" element={<TrainerDashboard />} />
                <Route path="courses" element={<CourseManagementPage />} />
                <Route path="courses/:courseId" element={<CourseDetailPlayerPage />} />
                <Route path="companies" element={<TrainerCompaniesPage />} />
                <Route path="live-classes" element={<TrainerLiveClassesPage />} />
                <Route path="assignments" element={<TrainerAssignmentsPage />} />
                <Route path="quizzes" element={<TrainerQuizzesPage />} />
                <Route path="availability" element={<TrainerAvailabilityPage />} />
              </Route>

              {/* Student Routes */}
              <Route
                path="/student"
                element={
                  <ProtectedRoute allowedRoles={['student']}>
                    <DashboardLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="dashboard" element={<StudentDashboard />} />
                <Route path="courses" element={<StudentCoursesPage />} />
                <Route path="courses/:courseId" element={<CourseDetailPlayerPage />} />
                <Route path="catalog" element={<StudentCatalogPage />} />
                <Route path="live-classes" element={<StudentLiveClassesPage />} />
                <Route path="assessments" element={<StudentAssessmentsPage />} />
                <Route path="certificates" element={<StudentCertificatesPage />} />
                <Route path="payments" element={<StudentPaymentsPage />} />
              </Route>

              <Route path="*" element={<RootRedirect />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </MotionConfig>
  );
}
