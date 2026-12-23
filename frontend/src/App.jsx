import { Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'react-hot-toast';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { PageLoader } from './components/ui/Skeleton';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { lazyPage } from './routes/routeLoaders';
import { getHomePathForUser } from './utils/formatters';

const LoginPage = lazyPage('LoginPage');
const OrganizationRegisterPage = lazyPage('OrganizationRegisterPage');
const ForgotPasswordPage = lazyPage('ForgotPasswordPage');
const SetupPasswordPage = lazyPage('SetupPasswordPage');
const CertificateVerifyPage = lazyPage('CertificateVerifyPage');
const ProfilePage = lazyPage('ProfilePage');

const SuperAdminDashboard = lazyPage('SuperAdminDashboard');
const InstitutionsPage = lazyPage('InstitutionsPage');
const InstitutionFormPage = lazyPage('InstitutionFormPage');
const ClassUpdatesPage = lazyPage('ClassUpdatesPage');
const ReallocationRequestsPage = lazyPage('ReallocationRequestsPage');
const SuperAdminCertificatesPage = lazyPage('SuperAdminCertificatesPage');
const PaymentsReportsPage = lazyPage('PaymentsReportsPage');
const EmailLogsPage = lazyPage('EmailLogsPage');
const AuditLogsPage = lazyPage('AuditLogsPage');

const OrganizationDashboard = lazyPage('OrganizationDashboard');
const OrganizationStudentsPage = lazyPage('OrganizationStudentsPage');
const OrganizationReportsPage = lazyPage('OrganizationReportsPage');
const OrganizationCertificateCustomizePage = lazyPage('OrganizationCertificateCustomizePage');

const TrainersManagementPage = lazyPage('TrainersManagementPage');
const TrainerFormPage = lazyPage('TrainerFormPage');
const TrainerDetailsPage = lazyPage('TrainerDetailsPage');
const StudentsManagementPage = lazyPage('StudentsManagementPage');
const StudentFormPage = lazyPage('StudentFormPage');
const StudentDetailsPage = lazyPage('StudentDetailsPage');

const TrainerDashboard = lazyPage('TrainerDashboard');
const TrainerLiveClassesPage = lazyPage('TrainerLiveClassesPage');
const TrainerAssignmentsPage = lazyPage('TrainerAssignmentsPage');
const TrainerQuizzesPage = lazyPage('TrainerQuizzesPage');
const TrainerAvailabilityPage = lazyPage('TrainerAvailabilityPage');

const StudentDashboard = lazyPage('StudentDashboard');
const StudentCoursesPage = lazyPage('StudentCoursesPage');
const StudentLiveClassesPage = lazyPage('StudentLiveClassesPage');
const StudentAssessmentsPage = lazyPage('StudentAssessmentsPage');
const StudentCertificatesPage = lazyPage('StudentCertificatesPage');

const CourseManagementPage = lazyPage('CourseManagementPage');
const CourseCreatePage = lazyPage('CourseCreatePage');
const CourseDetailPlayerPage = lazyPage('CourseDetailPlayerPage');
const CategoryCurriculumPage = lazyPage('CategoryCurriculumPage');
const BatchesPage = lazyPage('BatchesPage');
const BatchDetailsPage = lazyPage('BatchDetailsPage');
const CourseDiscussionsPage = lazyPage('CourseDiscussionsPage');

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
    <ErrorBoundary>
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
                <Route path="/admin/login" element={<Navigate to="/login" replace />} />
                <Route path="/register/organization" element={<GuestOnly><OrganizationRegisterPage /></GuestOnly>} />
                <Route path="/forgot-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />
                <Route path="/reset-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />
                <Route
                  path="/setup-password"
                  element={
                    <ProtectedRoute allowTempPassword>
                      <SetupPasswordPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/verify/:certificateNumber" element={<CertificateVerifyPage />} />
                <Route path="/verify" element={<CertificateVerifyPage />} />

                {/* Shared Profile Route (Accessible when temporary password reset is required) */}
                <Route
                  path="/profile"
                  element={
                    <ProtectedRoute allowTempPassword>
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
                  <Route path="companies" element={<Navigate to="/super-admin/institutions" replace />} />
                  <Route path="institutions" element={<InstitutionsPage />} />
                  <Route path="institutions/new" element={<InstitutionFormPage />} />
                  <Route path="institutions/:institutionId/edit" element={<InstitutionFormPage />} />
                  <Route path="trainers" element={<TrainersManagementPage />} />
                  <Route path="trainers/new" element={<TrainerFormPage />} />
                  <Route path="trainers/:userId" element={<TrainerDetailsPage />} />
                  <Route path="trainers/:userId/edit" element={<TrainerFormPage />} />
                  <Route path="students" element={<StudentsManagementPage />} />
                  <Route path="students/new" element={<StudentFormPage />} />
                  <Route path="students/:userId" element={<StudentDetailsPage />} />
                  <Route path="students/:userId/edit" element={<StudentFormPage />} />
                  <Route path="class-updates" element={<ClassUpdatesPage />} />
                  <Route path="reallocation-requests" element={<ReallocationRequestsPage />} />
                  <Route path="certificates" element={<SuperAdminCertificatesPage />} />
                  <Route path="courses" element={<CourseManagementPage />} />
                  <Route path="courses/new" element={<CourseCreatePage />} />
                  <Route path="courses/:courseId" element={<CourseDetailPlayerPage />} />
                  <Route path="categories/:categoryId" element={<CategoryCurriculumPage />} />
                  <Route path="batches" element={<BatchesPage />} />
                  <Route path="batches/:batchId" element={<BatchDetailsPage />} />
                  <Route path="discussions" element={<CourseDiscussionsPage />} />
                  <Route path="reports" element={<PaymentsReportsPage />} />
                  <Route path="emails" element={<EmailLogsPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                  <Route path="settings" element={<Navigate to="/profile" replace />} />
                </Route>

                {/* Organization Routes */}
                <Route
                  path="/organization"
                  element={
                    <ProtectedRoute allowedRoles={['organization']}>
                      <DashboardLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route path="dashboard" element={<OrganizationDashboard />} />
                  <Route path="students" element={<OrganizationStudentsPage />} />
                  <Route path="students/new" element={<StudentFormPage />} />
                  <Route path="students/:userId" element={<StudentDetailsPage />} />
                  <Route path="students/:userId/edit" element={<StudentFormPage />} />
                  <Route path="courses" element={<CourseManagementPage />} />
                  <Route path="courses/new" element={<Navigate to="/organization/courses" replace />} />
                  <Route path="courses/:courseId" element={<CourseDetailPlayerPage />} />
                  <Route path="categories/:categoryId" element={<CategoryCurriculumPage />} />
                  <Route path="batches" element={<BatchesPage />} />
                  <Route path="batches/:batchId" element={<BatchDetailsPage />} />
                  <Route path="discussions" element={<CourseDiscussionsPage />} />
                  <Route path="reports" element={<OrganizationReportsPage />} />
                  <Route path="certificates/customize" element={<OrganizationCertificateCustomizePage />} />
                  <Route path="emails" element={<EmailLogsPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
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
                  <Route path="courses/new" element={<Navigate to="/trainer/courses" replace />} />
                  <Route path="courses/:courseId" element={<CourseDetailPlayerPage />} />
                  <Route path="categories/:categoryId" element={<CategoryCurriculumPage />} />
                  <Route path="batches" element={<BatchesPage />} />
                  <Route path="batches/:batchId" element={<BatchDetailsPage />} />
                  <Route path="live-classes" element={<TrainerLiveClassesPage />} />
                  <Route path="assignments" element={<TrainerAssignmentsPage />} />
                  <Route path="quizzes" element={<TrainerQuizzesPage />} />
                  <Route path="discussions" element={<CourseDiscussionsPage />} />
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
                  <Route path="categories/:categoryId" element={<CategoryCurriculumPage />} />
                  <Route path="batches" element={<BatchesPage />} />
                  <Route path="batches/:batchId" element={<BatchDetailsPage />} />
                  <Route path="live-classes" element={<StudentLiveClassesPage />} />
                  <Route path="assessments" element={<StudentAssessmentsPage />} />
                  <Route path="discussions" element={<CourseDiscussionsPage />} />
                  <Route path="certificates" element={<StudentCertificatesPage />} />
                </Route>

                <Route path="*" element={<RootRedirect />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
