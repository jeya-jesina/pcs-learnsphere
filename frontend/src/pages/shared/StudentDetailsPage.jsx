import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  GraduationCap,
  Info,
  KeyRound,
  Layers,
  Mail,
  Phone,
  Power,
  Sparkles,
  User,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

function getInitials(name) {
  if (!name) return 'ST';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getStudentTypeLabel(student) {
  if (student.institution?.institution_type === 'college_management' || student.company?.organization_type === 'College') {
    return 'College Management';
  }
  if (student.institution?.institution_type === 'institution' || student.management_type === 'institution') {
    return 'Institution Student';
  }
  if (student.company?.company_type === 'organization') {
    return 'Organization Student';
  }
  if (student.management_type === 'super_admin_managed') {
    return 'PCS Student';
  }
  return 'Student';
}

function parseSkillsList(skillsValue, expertiseValue) {
  const seen = new Set();
  const result = [];

  for (const raw of [skillsValue, expertiseValue]) {
    if (!raw) continue;
    const parts = Array.isArray(raw)
      ? raw.map((item) => String(item ?? '').trim())
      : String(raw)
          .split(/[,;|\n]+/)
          .map((item) => item.trim());

    for (const part of parts) {
      if (!part) continue;
      const key = part.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(part);
      }
    }
  }

  return result;
}

export function StudentDetailsPage() {
  const { userId } = useParams();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmStatusTarget, setConfirmStatusTarget] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [resendingCredentials, setResendingCredentials] = useState(false);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`${baseApi}/users/${userId}`);
      setData(res.data);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseApi, userId]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const handleConfirmStatusChange = async () => {
    if (!confirmStatusTarget) return;
    setStatusUpdating(true);
    try {
      const { student: targetStudent, nextStatus } = confirmStatusTarget;
      await api.patch(`${baseApi}/users/${targetStudent.id}/status`, { status: nextStatus });
      toast.success(
        nextStatus === 'active'
          ? `${targetStudent.name} has been activated.`
          : `${targetStudent.name} has been deactivated.`
      );
      setConfirmStatusTarget(null);
      await loadDetails();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to update student status.'));
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleResendCredentials = async () => {
    if (!data?.user?.id) return;
    setResendingCredentials(true);
    try {
      const res = await api.post(`/organization/users/${data.user.id}/resend-credentials`);
      toast.success(res.data.message || 'Temporary credentials emailed.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to resend credentials.'));
    } finally {
      setResendingCredentials(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error || 'Student not found'} onRetry={loadDetails} />;

  const student = data.user;
  const isInactive = student.status === 'inactive';
  const enrollments = data.enrollments || [];
  const batches = data.batches || [];
  const tasks = data.tasks || [];
  const certificates = data.certificates || [];
  const completedTasksCount = tasks.filter((t) => ['completed', 'graded', 'reviewed'].includes(t.status)).length;
  const skillsList = parseSkillsList(student.skills, student.expertise);
  const studentTypeLabel = getStudentTypeLabel(student);
  const institutionLabel =
    student.institution?.company_name || student.institution?.college_name || student.institution?.name || '';

  const personalFields = [
    { label: 'Full Name', value: student.name },
    { label: 'Student ID', value: student.user_code || `STD-${student.id}`, mono: true },
    { label: 'Email Address', value: student.email || 'Protected (Organization Private)' },
    { label: 'Phone Number', value: student.phone || 'Protected (Organization Private)' },
    ...(student.timezone ? [{ label: 'Timezone', value: student.timezone }] : []),
    ...(student.last_login_at ? [{ label: 'Last Login', value: formatDate(student.last_login_at, true) }] : []),
  ];

  const academicFields = [
    { label: 'College Name', value: student.college_name || '—' },
    { label: 'Degree', value: student.degree || '—' },
    { label: 'Primary Course', value: student.course?.title || '—' },
    { label: 'Purpose of Joining', value: student.purpose_of_joining || '—' },
    { label: 'Role / Designation', value: student.job_title || 'Learner' },
    { label: 'Organization', value: student.company?.company_name || '—' },
    ...(institutionLabel
      ? [
          {
            label: student.institution?.institution_type === 'college_management' ? 'College Management' : 'Institution',
            value: institutionLabel,
          },
        ]
      : []),
  ];

  const additionalFields = [
    { label: 'Student Category', value: studentTypeLabel },
    {
      label: 'Account Status',
      value: student.status ? `${student.status.charAt(0).toUpperCase()}${student.status.slice(1)}` : '—',
    },
    {
      label: 'Email Verification',
      value: student.email_verified_at ? `Verified (${formatDate(student.email_verified_at)})` : 'Pending / Not Verified',
    },
    ...(student.created_at ? [{ label: 'Joined On', value: formatDate(student.created_at) }] : []),
    ...(student.updated_at ? [{ label: 'Last Updated', value: formatDate(student.updated_at) }] : []),
    ...(student.availability_notes ? [{ label: 'Availability', value: student.availability_notes }] : []),
  ];

  const statItems = [
    { label: 'Enrollments', value: enrollments.length, icon: BookOpen, bg: 'bg-[#EEF2FF] text-[#2638A8]' },
    { label: 'Active Batches', value: batches.length, icon: Layers, bg: 'bg-sky-50 text-sky-700' },
    { label: 'Completed Tasks', value: completedTasksCount, icon: ClipboardCheck, bg: 'bg-emerald-50 text-emerald-700' },
    { label: 'Certificates', value: certificates.length, icon: Award, bg: 'bg-amber-50 text-amber-700' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: `${basePath}/dashboard` },
          { label: 'Student Management', to: `${basePath}/students` },
          { label: student.name },
        ]}
        backAction={
          <Link
            to={`${basePath}/students`}
            aria-label="Back to Student List"
            title="Back to Student List"
            className="text-[#11156B] hover:text-[#4F6BED] transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
        }
        title="Student Profile"
        subtitle="View personal, academic, and enrollment details and manage student account status."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!isSuperAdmin && (
              <Button
                variant="outline"
                loading={resendingCredentials}
                onClick={handleResendCredentials}
                title="Reset & email fresh temporary credentials"
              >
                <KeyRound className="h-4 w-4" /> Resend Credentials
              </Button>
            )}
            <Link
              to={`${basePath}/students/${student.id}/edit`}
              state={{ returnTo: `${basePath}/students/${student.id}` }}
            >
              <Button variant="secondary">
                <Edit3 className="h-4 w-4" /> Edit
              </Button>
            </Link>
            {isInactive ? (
              <Button
                variant="primary"
                onClick={() => setConfirmStatusTarget({ student, nextStatus: 'active' })}
              >
                <CheckCircle2 className="h-4 w-4" /> Activate
              </Button>
            ) : (
              <Button
                variant="danger"
                onClick={() => setConfirmStatusTarget({ student, nextStatus: 'inactive' })}
              >
                <Power className="h-4 w-4" /> Deactivate
              </Button>
            )}
          </div>
        }
      />

      {/* Profile Header */}
      <Card className="overflow-hidden border-[#DCE3FA] shadow-sm">
        <div className="h-2 bg-gradient-to-r from-[#11156B] via-[#2638A8] to-[#4F6BED]" />
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
            {student.avatar ? (
              <img
                src={student.avatar}
                alt={student.name}
                className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl object-cover border-2 border-[#E2E7FB] shrink-0 shadow-sm"
              />
            ) : (
              <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-gradient-to-br from-[#11156B] to-[#4F6BED] text-white flex items-center justify-center text-xl sm:text-2xl font-bold tracking-tight shrink-0 shadow-sm">
                {getInitials(student.name)}
              </div>
            )}

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl sm:text-2xl font-bold text-[#11156B] truncate">{student.name}</h2>
                <span className="inline-flex items-center rounded-lg bg-[#EEF2FF] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#2638A8] border border-[#DCE3FA]">
                  {student.user_code || `STD-${student.id}`}
                </span>
                <Badge status={student.status}>
                  {student.status === 'active' ? 'Active' : student.status === 'inactive' ? 'Inactive' : student.status}
                </Badge>
                <Badge tone="blue">{studentTypeLabel}</Badge>
                {student.purpose_of_joining && (
                  <Badge tone={student.purpose_of_joining === 'Internship' ? 'primary' : student.purpose_of_joining === 'Course' ? 'green' : 'navy'}>
                    {student.purpose_of_joining}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs sm:text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Mail className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                  <span className="truncate">{student.email || 'Protected (Organization Private)'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                  <span>{student.phone || 'Protected (Organization Private)'}</span>
                </span>
                {(institutionLabel || student.company?.company_name) && (
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                    <span>{institutionLabel || student.company?.company_name}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>

      <div className="space-y-5">
        {/* Summary Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {statItems.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label} className="p-4 border-[#E2E7FB] flex items-center gap-3.5 shadow-sm">
                  <div className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${item.bg}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500 truncate">{item.label}</p>
                    <p className="text-xl font-bold text-[#11156B]">{item.value}</p>
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Personal Information */}
            <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
                <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                  <User className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#11156B]">Personal Information</h3>
                  <p className="text-[11px] text-slate-500">Identity and contact details</p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                {personalFields.map((field) => (
                  <div key={field.label} className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-slate-500">{field.label}</dt>
                    <dd className={`mt-0.5 text-sm font-semibold text-slate-800 break-words ${field.mono ? 'font-mono text-[#11156B]' : ''}`}>
                      {field.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>

            {/* Academic Information */}
            <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
                <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                  <GraduationCap className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#11156B]">Academic & Enrollment Information</h3>
                  <p className="text-[11px] text-slate-500">College, qualification, and program track</p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                {academicFields.map((field) => (
                  <div key={field.label} className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-slate-500">{field.label}</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-slate-800 break-words">{field.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>

          {skillsList.length > 0 && (
            <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF2FF]">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#11156B]">Skills & Expertise</h3>
                    <p className="text-[11px] text-slate-500">Recorded technical skills and focus areas</p>
                  </div>
                </div>
                <Badge tone="blue">{skillsList.length} {skillsList.length === 1 ? 'Skill' : 'Skills'}</Badge>
              </div>

              <div className="flex flex-wrap gap-2">
                {skillsList.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF2FF] px-3.5 py-1.5 text-xs font-semibold text-[#11156B] border border-[#DCE3FA]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4F6BED]" />
                    {skill}
                  </span>
                ))}
              </div>
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Assigned Courses & Batches */}
            <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
                <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#11156B]">Assigned Courses & Batches</h3>
                  <p className="text-[11px] text-slate-500">Active course enrollments and batch allocations</p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Enrolled Courses ({enrollments.length || (student.course ? 1 : 0)})
                  </p>
                  {enrollments.length > 0 ? (
                    <div className="space-y-2">
                      {enrollments.map((en) => (
                        <div
                          key={en.id}
                          className="w-full flex items-center justify-between gap-3 rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5 text-left"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#11156B] truncate">{en.course?.title || 'Course'}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {en.batch?.name ? `Batch: ${en.batch.name}` : 'Batch pending allocation'}
                            </p>
                          </div>
                          <Badge tone="blue">{en.progress_percent ?? 0}%</Badge>
                        </div>
                      ))}
                    </div>
                  ) : student.course ? (
                    <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF2FF] px-3 py-1.5 text-xs font-semibold text-[#11156B] border border-[#DCE3FA]">
                      <BookOpen className="h-3.5 w-3.5 text-[#2638A8]" />
                      {student.course.title}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">No courses assigned yet.</p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Assigned Batches ({batches.length})
                  </p>
                  {batches.length === 0 ? (
                    <p className="text-xs text-slate-400">No batches assigned yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {batches.map((b) => (
                        <Link
                          key={b.id}
                          to={`${basePath}/batches/${b.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#F8FAFF] hover:bg-[#EEF2FF] px-3 py-1.5 text-xs font-semibold text-[#11156B] border border-[#DCE3FA] transition-colors"
                        >
                          <Layers className="h-3.5 w-3.5 text-[#2638A8]" />
                          <span>{b.name}</span>
                          {b.batch_code && <span className="font-mono text-[11px] text-[#4F6BED]">({b.batch_code})</span>}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>

            {/* Additional Information */}
            <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
                <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                  <Info className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#11156B]">Additional Information</h3>
                  <p className="text-[11px] text-slate-500">Account activity, verification, and metadata</p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                {additionalFields.map((field) => (
                  <div key={field.label} className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-slate-500">{field.label}</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-slate-800 break-words">{field.value}</dd>
                  </div>
                ))}
              </dl>

              {student.bio && (
                <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-3 text-xs">
                  <p className="text-[11px] font-medium text-slate-500">Bio / Notes</p>
                  <p className="mt-1 text-slate-700 leading-relaxed whitespace-pre-line">{student.bio}</p>
                </div>
              )}
            </Card>
          </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmStatusTarget)}
        onClose={() => !statusUpdating && setConfirmStatusTarget(null)}
        onConfirm={handleConfirmStatusChange}
        loading={statusUpdating}
        variant={confirmStatusTarget?.nextStatus === 'inactive' ? 'danger' : 'primary'}
        title={confirmStatusTarget?.nextStatus === 'inactive' ? 'Deactivate Student' : 'Activate Student'}
        message={
          confirmStatusTarget?.nextStatus === 'inactive'
            ? `Are you sure you want to deactivate ${confirmStatusTarget?.student?.name}? They will no longer be able to sign in until reactivated.`
            : `Are you sure you want to activate ${confirmStatusTarget?.student?.name}? They will regain access to the student portal.`
        }
        confirmLabel={confirmStatusTarget?.nextStatus === 'inactive' ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
}
