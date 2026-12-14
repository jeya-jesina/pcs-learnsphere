import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'react-hot-toast';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { PageLoader } from './components/ui/Skeleton';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { getHomePathForUser } from './utils/formatters';

const lazyPage = (importer, name) =>
  lazy(() => importer().then((m) => ({ default: m[name] })));

const LoginPage = lazyPage(() => import('./pages/auth/LoginPage'), 'LoginPage');
const OrganizationRegisterPage = lazyPage(() => import('./pages/auth/OrganizationRegisterPage'), 'OrganizationRegisterPage');
const ForgotPasswordPage = lazyPage(() => import('./pages/auth/ForgotPasswordPage'), 'ForgotPasswordPage');
const SetupPasswordPage = lazyPage(() => import('./pages/auth/SetupPasswordPage'), 'SetupPasswordPage');
const CertificateVerifyPage = lazyPage(() => import('./pages/public/CertificateVerifyPage'), 'CertificateVerifyPage');
const ProfilePage = lazyPage(() => import('./pages/ProfilePage'), 'ProfilePage');

const SuperAdminDashboard = lazyPage(() => import('./dashboards/SuperAdminDashboard'), 'SuperAdminDashboard');
const CompaniesPage = lazyPage(() => import('./pages/superAdmin/CompaniesPage'), 'CompaniesPage');
const InstitutionsPage = lazyPage(() => import('./pages/superAdmin/InstitutionsPage'), 'InstitutionsPage');
const InstitutionFormPage = lazyPage(() => import('./pages/superAdmin/InstitutionFormPage'), 'InstitutionFormPage');
const ClassUpdatesPage = lazyPage(() => import('./pages/superAdmin/ClassUpdatesPage'), 'ClassUpdatesPage');
const ReallocationRequestsPage = lazyPage(() => import('./pages/superAdmin/ReallocationRequestsPage'), 'ReallocationRequestsPage');
const PaymentsReportsPage = lazyPage(() => import('./pages/superAdmin/PaymentsReportsPage'), 'PaymentsReportsPage');
const EmailLogsPage = lazyPage(() => import('./pages/superAdmin/EmailLogsPage'), 'EmailLogsPage');
const AuditLogsPage = lazyPage(() => import('./pages/superAdmin/AuditLogsPage'), 'AuditLogsPage');

const OrganizationDashboard = lazyPage(() => import('./dashboards/OrganizationDashboard'), 'OrganizationDashboard');
const OrganizationStudentsPage = lazyPage(() => import('./pages/organization/OrganizationStudentsPage'), 'OrganizationStudentsPage');
const OrganizationReportsPage = lazyPage(() => import('./pages/organization/OrganizationReportsPage'), 'OrganizationReportsPage');
const OrganizationCertificateCustomizePage = lazyPage(() => import('./pages/organization/OrganizationCertificateCustomizePage'), 'OrganizationCertificateCustomizePage');

const TrainersManagementPage = lazyPage(() => import('./pages/shared/TrainersManagementPage'), 'TrainersManagementPage');
const TrainerFormPage = lazyPage(() => import('./pages/shared/TrainerFormPage'), 'TrainerFormPage');
const TrainerDetailsPage = lazyPage(() => import('./pages/shared/TrainerDetailsPage'), 'TrainerDetailsPage');
const StudentsManagementPage = lazyPage(() => import('./pages/shared/StudentsManagementPage'), 'StudentsManagementPage');
const StudentDetailsPage = lazyPage(() => import('./pages/shared/StudentDetailsPage'), 'StudentDetailsPage');

const TrainerDashboard = lazyPage(() => import('./dashboards/TrainerDashboard'), 'TrainerDashboard');
const TrainerLiveClassesPage = lazyPage(() => import('./pages/trainer/TrainerLiveClassesPage'), 'TrainerLiveClassesPage');
const TrainerAssignmentsPage = lazyPage(() => import('./pages/trainer/TrainerAssignmentsPage'), 'TrainerAssignmentsPage');
const TrainerQuizzesPage = lazyPage(() => import('./pages/trainer/TrainerQuizzesPage'), 'TrainerQuizzesPage');
const TrainerAvailabilityPage = lazyPage(() => import('./pages/trainer/TrainerAvailabilityPage'), 'TrainerAvailabilityPage');

const StudentDashboard = lazyPage(() => import('./dashboards/StudentDashboard'), 'StudentDashboard');
const StudentCoursesPage = lazyPage(() => import('./pages/student/StudentCoursesPage'), 'StudentCoursesPage');
const StudentLiveClassesPage = lazyPage(() => import('./pages/student/StudentLiveClassesPage'), 'StudentLiveClassesPage');
const StudentAssessmentsPage = lazyPage(() => import('./pages/student/StudentAssessmentsPage'), 'StudentAssessmentsPage');
const StudentCertificatesPage = lazyPage(() => import('./pages/student/StudentCertificatesPage'), 'StudentCertificatesPage');

const CourseManagementPage = lazyPage(() => import('./pages/courses/CourseManagementPage'), 'CourseManagementPage');
const CourseCreatePage = lazyPage(() => import('./pages/courses/CourseCreatePage'), 'CourseCreatePage');
const CourseDetailPlayerPage = lazyPage(() => import('./pages/courses/CourseDetailPlayerPage'), 'CourseDetailPlayerPage');
const CategoryCurriculumPage = lazyPage(() => import('./pages/courses/CategoryCurriculumPage'), 'CategoryCurriculumPage');
const BatchesPage = lazyPage(() => import('./pages/shared/BatchesPage'), 'BatchesPage');
const BatchDetailsPage = lazyPage(() => import('./pages/shared/BatchDetailsPage'), 'BatchDetailsPage');
const CourseDiscussionsPage = lazyPage(() => import('./pages/shared/CourseDiscussionsPage'), 'CourseDiscussionsPage');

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
                  <Route path="companies" element={<CompaniesPage />} />
                  <Route path="institutions" element={<InstitutionsPage />} />
                  <Route path="institutions/new" element={<InstitutionFormPage />} />
                  <Route path="institutions/:institutionId/edit" element={<InstitutionFormPage />} />
                  <Route path="trainers" element={<TrainersManagementPage />} />
                  <Route path="trainers/new" element={<TrainerFormPage />} />
                  <Route path="trainers/:userId" element={<TrainerDetailsPage />} />
                  <Route path="trainers/:userId/edit" element={<TrainerFormPage />} />
                  <Route path="students" element={<StudentsManagementPage />} />
                  <Route path="students/new" element={<StudentsManagementPage initialMode="create" />} />
                  <Route path="students/:userId" element={<StudentDetailsPage />} />
                  <Route path="students/:userId/edit" element={<StudentsManagementPage initialMode="edit" />} />
                  <Route path="class-updates" element={<ClassUpdatesPage />} />
                  <Route path="reallocation-requests" element={<ReallocationRequestsPage />} />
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
                  <Route path="students/new" element={<OrganizationStudentsPage initialMode="create" />} />
                  <Route path="students/:userId" element={<StudentDetailsPage />} />
                  <Route path="students/:userId/edit" element={<OrganizationStudentsPage initialMode="edit" />} />
                  <Route path="courses" element={<CourseManagementPage />} />
                  <Route path="courses/new" element={<CourseCreatePage />} />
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
                  <Route path="courses/new" element={<CourseCreatePage />} />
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
