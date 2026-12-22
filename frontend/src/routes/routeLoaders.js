import { lazy } from 'react';

export const PAGE_IMPORTERS = {
  LoginPage: () => import('../pages/auth/LoginPage'),
  OrganizationRegisterPage: () => import('../pages/auth/OrganizationRegisterPage'),
  ForgotPasswordPage: () => import('../pages/auth/ForgotPasswordPage'),
  SetupPasswordPage: () => import('../pages/auth/SetupPasswordPage'),
  CertificateVerifyPage: () => import('../pages/public/CertificateVerifyPage'),
  ProfilePage: () => import('../pages/ProfilePage'),

  SuperAdminDashboard: () => import('../dashboards/SuperAdminDashboard'),
  InstitutionsPage: () => import('../pages/superAdmin/InstitutionsPage'),
  InstitutionFormPage: () => import('../pages/superAdmin/InstitutionFormPage'),
  ClassUpdatesPage: () => import('../pages/superAdmin/ClassUpdatesPage'),
  ReallocationRequestsPage: () => import('../pages/superAdmin/ReallocationRequestsPage'),
  SuperAdminCertificatesPage: () => import('../pages/superAdmin/SuperAdminCertificatesPage'),
  PaymentsReportsPage: () => import('../pages/superAdmin/PaymentsReportsPage'),
  EmailLogsPage: () => import('../pages/superAdmin/EmailLogsPage'),
  AuditLogsPage: () => import('../pages/superAdmin/AuditLogsPage'),

  OrganizationDashboard: () => import('../dashboards/OrganizationDashboard'),
  OrganizationStudentsPage: () => import('../pages/organization/OrganizationStudentsPage'),
  OrganizationReportsPage: () => import('../pages/organization/OrganizationReportsPage'),
  OrganizationCertificateCustomizePage: () =>
    import('../pages/organization/OrganizationCertificateCustomizePage'),

  TrainersManagementPage: () => import('../pages/shared/TrainersManagementPage'),
  TrainerFormPage: () => import('../pages/shared/TrainerFormPage'),
  TrainerDetailsPage: () => import('../pages/shared/TrainerDetailsPage'),
  StudentsManagementPage: () => import('../pages/shared/StudentsManagementPage'),
  StudentFormPage: () => import('../pages/shared/StudentFormPage'),
  StudentDetailsPage: () => import('../pages/shared/StudentDetailsPage'),

  TrainerDashboard: () => import('../dashboards/TrainerDashboard'),
  TrainerLiveClassesPage: () => import('../pages/trainer/TrainerLiveClassesPage'),
  TrainerAssignmentsPage: () => import('../pages/trainer/TrainerAssignmentsPage'),
  TrainerQuizzesPage: () => import('../pages/trainer/TrainerQuizzesPage'),
  TrainerAvailabilityPage: () => import('../pages/trainer/TrainerAvailabilityPage'),

  StudentDashboard: () => import('../dashboards/StudentDashboard'),
  StudentCoursesPage: () => import('../pages/student/StudentCoursesPage'),
  StudentLiveClassesPage: () => import('../pages/student/StudentLiveClassesPage'),
  StudentAssessmentsPage: () => import('../pages/student/StudentAssessmentsPage'),
  StudentCertificatesPage: () => import('../pages/student/StudentCertificatesPage'),

  CourseManagementPage: () => import('../pages/courses/CourseManagementPage'),
  CourseCreatePage: () => import('../pages/courses/CourseCreatePage'),
  CourseDetailPlayerPage: () => import('../pages/courses/CourseDetailPlayerPage'),
  CategoryCurriculumPage: () => import('../pages/courses/CategoryCurriculumPage'),
  BatchesPage: () => import('../pages/shared/BatchesPage'),
  BatchDetailsPage: () => import('../pages/shared/BatchDetailsPage'),
  CourseDiscussionsPage: () => import('../pages/shared/CourseDiscussionsPage'),
};

export function lazyPage(name) {
  const importer = PAGE_IMPORTERS[name];
  return lazy(() => importer().then((m) => ({ default: m[name] })));
}

const ROUTE_TO_LOADER = {
  '/profile': 'ProfilePage',

  '/super-admin/dashboard': 'SuperAdminDashboard',
  '/super-admin/institutions': 'InstitutionsPage',
  '/super-admin/trainers': 'TrainersManagementPage',
  '/super-admin/students': 'StudentsManagementPage',
  '/super-admin/courses': 'CourseManagementPage',
  '/super-admin/batches': 'BatchesPage',
  '/super-admin/class-updates': 'ClassUpdatesPage',
  '/super-admin/reallocation-requests': 'ReallocationRequestsPage',
  '/super-admin/certificates': 'SuperAdminCertificatesPage',
  '/super-admin/discussions': 'CourseDiscussionsPage',
  '/super-admin/reports': 'PaymentsReportsPage',
  '/super-admin/emails': 'EmailLogsPage',
  '/super-admin/audit-logs': 'AuditLogsPage',

  '/organization/dashboard': 'OrganizationDashboard',
  '/organization/students': 'OrganizationStudentsPage',
  '/organization/courses': 'CourseManagementPage',
  '/organization/batches': 'BatchesPage',
  '/organization/discussions': 'CourseDiscussionsPage',
  '/organization/reports': 'OrganizationReportsPage',
  '/organization/emails': 'EmailLogsPage',
  '/organization/audit-logs': 'AuditLogsPage',

  '/trainer/dashboard': 'TrainerDashboard',
  '/trainer/courses': 'CourseManagementPage',
  '/trainer/batches': 'BatchesPage',
  '/trainer/live-classes': 'TrainerLiveClassesPage',
  '/trainer/assignments': 'TrainerAssignmentsPage',
  '/trainer/discussions': 'CourseDiscussionsPage',
  '/trainer/availability': 'TrainerAvailabilityPage',

  '/student/dashboard': 'StudentDashboard',
  '/student/batches': 'BatchesPage',
  '/student/courses': 'StudentCoursesPage',
  '/student/live-classes': 'StudentLiveClassesPage',
  '/student/assessments': 'StudentAssessmentsPage',
  '/student/discussions': 'CourseDiscussionsPage',
  '/student/certificates': 'StudentCertificatesPage',
};

const ROLE_PREFETCH_KEYS = {
  super_admin: [
    'SuperAdminDashboard',
    'InstitutionsPage',
    'TrainersManagementPage',
    'StudentsManagementPage',
    'CourseManagementPage',
    'BatchesPage',
    'ClassUpdatesPage',
    'ReallocationRequestsPage',
    'CourseDiscussionsPage',
    'PaymentsReportsPage',
    'EmailLogsPage',
    'AuditLogsPage',
    'ProfilePage',
  ],
  organization: [
    'OrganizationDashboard',
    'OrganizationStudentsPage',
    'CourseManagementPage',
    'BatchesPage',
    'CourseDiscussionsPage',
    'OrganizationReportsPage',
    'EmailLogsPage',
    'AuditLogsPage',
    'ProfilePage',
  ],
  trainer: [
    'TrainerDashboard',
    'CourseManagementPage',
    'BatchesPage',
    'TrainerLiveClassesPage',
    'TrainerAssignmentsPage',
    'CourseDiscussionsPage',
    'TrainerAvailabilityPage',
    'ProfilePage',
  ],
  student: [
    'StudentDashboard',
    'BatchesPage',
    'StudentCoursesPage',
    'StudentLiveClassesPage',
    'StudentAssessmentsPage',
    'CourseDiscussionsPage',
    'StudentCertificatesPage',
    'ProfilePage',
  ],
};

const prefetchedKeys = new Set();

export function prefetchLoader(key) {
  if (!key || prefetchedKeys.has(key)) return;
  const importer = PAGE_IMPORTERS[key];
  if (!importer) return;
  prefetchedKeys.add(key);
  importer().catch(() => {
    prefetchedKeys.delete(key);
  });
}

export function prefetchPath(path) {
  const loaderKey = ROUTE_TO_LOADER[path];
  if (loaderKey) {
    prefetchLoader(loaderKey);
  }
}

export function scheduleRolePrefetch(role) {
  const keys = ROLE_PREFETCH_KEYS[role];
  if (!keys || keys.length === 0) return () => {};

  let cancelled = false;
  let timerId = null;
  let idleId = null;
  let idx = 0;

  const loadNext = () => {
    if (cancelled || idx >= keys.length) return;
    prefetchLoader(keys[idx]);
    idx += 1;
    if (idx < keys.length) {
      timerId = window.setTimeout(loadNext, 90);
    }
  };

  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    idleId = window.requestIdleCallback(loadNext, { timeout: 600 });
  } else {
    timerId = window.setTimeout(loadNext, 250);
  }

  return () => {
    cancelled = true;
    if (timerId !== null) window.clearTimeout(timerId);
    if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleId);
    }
  };
}
