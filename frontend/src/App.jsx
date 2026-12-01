import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { getHomePathForUser } from './utils/formatters';

import { LoginPage } from './pages/auth/LoginPage';
import { VendorRegisterPage } from './pages/auth/VendorRegisterPage';
import { StudentRegisterPage } from './pages/auth/StudentRegisterPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ProfilePage } from './pages/ProfilePage';

import { SuperAdminDashboard } from './dashboards/SuperAdminDashboard';
import { CompaniesPage } from './pages/superAdmin/CompaniesPage';
import { TrainerSharingAdminPage } from './pages/superAdmin/TrainerSharingAdminPage';
import { UsersManagementPage } from './pages/superAdmin/UsersManagementPage';
import { PlansAdminPage } from './pages/superAdmin/PlansAdminPage';
import { PaymentsReportsPage } from './pages/superAdmin/PaymentsReportsPage';
import { SettingsCategoriesPage } from './pages/superAdmin/SettingsCategoriesPage';

import { VendorDashboard } from './dashboards/VendorDashboard';
import { VendorPendingPage } from './pages/vendor/VendorPendingPage';
import { VendorSubscriptionPage } from './pages/vendor/VendorSubscriptionPage';
import { VendorCompanyPage } from './pages/vendor/VendorCompanyPage';
import { VendorUsersPage } from './pages/vendor/VendorUsersPage';
import { VendorTrainerRequestsPage } from './pages/vendor/VendorTrainerRequestsPage';
import { VendorReportsPage } from './pages/vendor/VendorReportsPage';

import { TrainerDashboard } from './dashboards/TrainerDashboard';
import { TrainerCompaniesPage } from './pages/trainer/TrainerCompaniesPage';
import { TrainerLiveClassesPage } from './pages/trainer/TrainerLiveClassesPage';
import { TrainerAssignmentsPage } from './pages/trainer/TrainerAssignmentsPage';
import { TrainerQuizzesPage } from './pages/trainer/TrainerQuizzesPage';
import { TrainerAvailabilityPage } from './pages/trainer/TrainerAvailabilityPage';

import { StudentDashboard } from './dashboards/StudentDashboard';
import { StudentCoursesPage } from './pages/student/StudentCoursesPage';
import { StudentCatalogPage } from './pages/student/StudentCatalogPage';
import { StudentLiveClassesPage } from './pages/student/StudentLiveClassesPage';
import { StudentAssessmentsPage } from './pages/student/StudentAssessmentsPage';
import { StudentCertificatesPage } from './pages/student/StudentCertificatesPage';
import { StudentPaymentsPage } from './pages/student/StudentPaymentsPage';

import { CourseManagementPage } from './pages/courses/CourseManagementPage';
import { CourseDetailPlayerPage } from './pages/courses/CourseDetailPlayerPage';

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
        </BrowserRouter>
      </AuthProvider>
    </MotionConfig>
  );
}
