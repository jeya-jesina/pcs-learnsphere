import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Edit3,
  FileText,
  Layers,
  Mail,
  Phone,
  Power,
  Sparkles,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { AllocateTrainerModal } from '../../components/trainers/AllocateTrainerModal';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';
import { TRAINER_DOCUMENT_FIELDS } from '../../utils/trainerDocuments';

function getInitials(name) {
  if (!name) return 'TR';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatEmploymentType(type) {
  if (type === 'full_time') return 'Full-Time';
  if (type === 'part_time') return 'Part-Time';
  return '—';
}

function parseSkillsList(skillsValue, expertiseValue) {
  const rawValues = [skillsValue, expertiseValue];
  const seen = new Set();
  const result = [];

  for (const raw of rawValues) {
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

export function TrainerDetailsPage() {
  const { userId } = useParams();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [docViewer, setDocViewer] = useState(null);
  const [allocateTarget, setAllocateTarget] = useState(null);
  const [confirmStatusTarget, setConfirmStatusTarget] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);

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

  const openDocument = async (trainer, doc) => {
    try {
      const res = await api.get(`/super-admin/users/${trainer.id}/documents/${doc.key}`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const fileName = trainer[doc.nameKey] || doc.label;
      const url = URL.createObjectURL(res.data);
      if (mime.startsWith('image/') || mime === 'application/pdf') {
        setDocViewer({ url, mime, title: `${trainer.name} — ${doc.label} (${fileName})` });
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName || `${trainer.user_code || 'trainer'}-${doc.key}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Unable to open trainer ${doc.label.toLowerCase()}.`));
    }
  };

  const closeDocViewer = () => {
    if (docViewer?.url) URL.revokeObjectURL(docViewer.url);
    setDocViewer(null);
  };

  const handleConfirmStatusChange = async () => {
    if (!confirmStatusTarget) return;
    setStatusUpdating(true);
    try {
      const { trainer: targetTrainer, nextStatus } = confirmStatusTarget;
      await api.patch(`${baseApi}/users/${targetTrainer.id}/status`, { status: nextStatus });
      toast.success(
        nextStatus === 'active'
          ? `${targetTrainer.name} has been activated.`
          : `${targetTrainer.name} has been deactivated.`
      );
      setConfirmStatusTarget(null);
      await loadDetails();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to update trainer status.'));
    } finally {
      setStatusUpdating(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error || 'Trainer not found'} onRetry={loadDetails} />;

  const trainer = data.user;
  const isPendingAllocation = !trainer.is_trainer_allocated || trainer.status === 'pending';
  const isInactive = trainer.status === 'inactive';
  const courses = data.courses || [];
  const batches = data.batches || [];
  const schedule = data.schedule || [];
  const studentProgress = data.student_progress || [];

  const personalFields = [
    { label: 'Full Name', value: trainer.name },
    { label: 'Email', value: trainer.email },
    { label: 'Phone Number', value: trainer.phone || '—' },
    ...(trainer.date_of_birth ? [{ label: 'Date of Birth', value: formatDate(trainer.date_of_birth) }] : []),
    ...(trainer.gender ? [{ label: 'Gender', value: trainer.gender }] : []),
    ...(trainer.address ? [{ label: 'Address', value: trainer.address }] : []),
    ...(trainer.timezone ? [{ label: 'Timezone', value: trainer.timezone }] : []),
  ];

  const skillsList = parseSkillsList(trainer.skills, trainer.expertise);

  const professionalFields = [
    { label: 'Employment Type', value: formatEmploymentType(trainer.employment_type) },
    ...(trainer.job_title ? [{ label: 'Designation / Role', value: trainer.job_title }] : []),
    ...(trainer.qualification ? [{ label: 'Qualification', value: trainer.qualification }] : []),
    ...(trainer.experience ? [{ label: 'Experience', value: trainer.experience }] : []),
    { label: 'Organization', value: trainer.company?.company_name || '—' },
    ...(trainer.trainer_allocated_at
      ? [{ label: 'Allocated On', value: formatDate(trainer.trainer_allocated_at) }]
      : []),
    ...(trainer.availability_notes ? [{ label: 'Availability', value: trainer.availability_notes }] : []),
  ];

  const statItems = [
    { label: 'Assigned Courses', value: courses.length, icon: BookOpen, bg: 'bg-[#EEF2FF] text-[#2638A8]' },
    { label: 'Assigned Batches', value: batches.length, icon: Layers, bg: 'bg-sky-50 text-sky-700' },
    { label: 'Scheduled Classes', value: schedule.length, icon: Calendar, bg: 'bg-amber-50 text-amber-700' },
    { label: 'Allocated Students', value: studentProgress.length, icon: Users, bg: 'bg-emerald-50 text-emerald-700' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: `${basePath}/dashboard` },
          { label: 'Trainer Management', to: `${basePath}/trainers` },
          { label: trainer.name },
        ]}
        backAction={
          <Link
            to={`${basePath}/trainers`}
            aria-label="Back to Trainer List"
            title="Back to Trainer List"
            className="text-[#11156B] hover:text-[#4F6BED] transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
        }
        title="Trainer Profile"
        subtitle="View trainer profile, skills, assigned batches, and manage account status."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`${basePath}/trainers/${trainer.id}/edit`}
              state={{ returnTo: `${basePath}/trainers/${trainer.id}` }}
            >
              <Button variant="secondary">
                <Edit3 className="h-4 w-4" /> Edit
              </Button>
            </Link>
            {isSuperAdmin && isPendingAllocation && (
              <Button onClick={() => setAllocateTarget(trainer)}>
                <UserCheck className="h-4 w-4" /> Allocate as Trainer
              </Button>
            )}
            {isSuperAdmin && !isPendingAllocation && (
              isInactive ? (
                <Button
                  variant="primary"
                  onClick={() => setConfirmStatusTarget({ trainer, nextStatus: 'active' })}
                >
                  <CheckCircle2 className="h-4 w-4" /> Activate
                </Button>
              ) : (
                <Button
                  variant="danger"
                  onClick={() => setConfirmStatusTarget({ trainer, nextStatus: 'inactive' })}
                >
                  <Power className="h-4 w-4" /> Deactivate
                </Button>
              )
            )}
          </div>
        }
      />

      {/* A. Profile Header */}
      <Card className="overflow-hidden border-[#DCE3FA] shadow-sm">
        <div className="h-2 bg-gradient-to-r from-[#11156B] via-[#2638A8] to-[#4F6BED]" />
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
            {trainer.avatar ? (
              <img
                src={trainer.avatar}
                alt={trainer.name}
                className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl object-cover border-2 border-[#E2E7FB] shrink-0 shadow-sm"
              />
            ) : (
              <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-gradient-to-br from-[#11156B] to-[#4F6BED] text-white flex items-center justify-center text-xl sm:text-2xl font-bold tracking-tight shrink-0 shadow-sm">
                {getInitials(trainer.name)}
              </div>
            )}

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl sm:text-2xl font-bold text-[#11156B] truncate">{trainer.name}</h2>
                <span className="inline-flex items-center rounded-lg bg-[#EEF2FF] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#2638A8] border border-[#DCE3FA]">
                  {trainer.user_code || `TR-${trainer.id}`}
                </span>
                {isPendingAllocation ? (
                  <Badge tone="warning">Pending Allocation</Badge>
                ) : (
                  <Badge status={trainer.status}>
                    {trainer.status === 'active' ? 'Active' : trainer.status === 'inactive' ? 'Inactive' : trainer.status}
                  </Badge>
                )}
                {trainer.employment_type && (
                  <Badge tone={trainer.employment_type === 'full_time' ? 'primary' : 'info'}>
                    {formatEmploymentType(trainer.employment_type)}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs sm:text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Mail className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                  <span className="truncate">{trainer.email}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                  <span>{trainer.phone || '—'}</span>
                </span>
                {trainer.company?.company_name && (
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                    <span>{trainer.company.company_name}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>

      <div className="space-y-5">
        {isSuperAdmin && isPendingAllocation && (
            <Card className="p-4 border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-amber-950">
                <p className="font-bold">Saved — Pending Trainer Allocation</p>
                <p className="mt-0.5 text-amber-800">
                  Details and documents are stored, and no credential email or notification has been sent yet. Allocate as Trainer when ready to activate portal access.
                </p>
              </div>
              <Button size="sm" onClick={() => setAllocateTarget(trainer)}>
                <UserCheck className="h-3.5 w-3.5" /> Allocate as Trainer
              </Button>
            </Card>
          )}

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
            {/* B. Personal Information */}
            <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
                <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                  <User className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#11156B]">Personal Information</h3>
                  <p className="text-[11px] text-slate-500">Contact and personal account details</p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {personalFields.map((field) => (
                  <div key={field.label} className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-slate-500">{field.label}</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-slate-800 break-words">{field.value}</dd>
                  </div>
                ))}
              </dl>

              {trainer.bio && (
                <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-3 text-xs">
                  <p className="text-[11px] font-medium text-slate-500">Bio / About</p>
                  <p className="mt-1 text-slate-700 leading-relaxed whitespace-pre-line">{trainer.bio}</p>
                </div>
              )}
            </Card>

            {/* C. Professional Information */}
            <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
                <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                  <Briefcase className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#11156B]">Professional Information</h3>
                  <p className="text-[11px] text-slate-500">Role, specialization, courses, and batches</p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {professionalFields.map((field) => (
                  <div key={field.label} className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-slate-500">{field.label}</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-slate-800 break-words">{field.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="space-y-3 pt-1">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Assigned Courses ({courses.length})
                  </p>
                  {courses.length === 0 ? (
                    <p className="text-xs text-slate-400">No courses assigned yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {courses.map((course) => (
                        <span
                          key={course.id}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#EEF2FF] px-2.5 py-1 text-xs font-semibold text-[#11156B] border border-[#DCE3FA]"
                        >
                          <BookOpen className="h-3 w-3 text-[#2638A8]" />
                          {course.title}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Assigned Batches ({batches.length})
                  </p>
                  {batches.length === 0 ? (
                    <p className="text-xs text-slate-400">No batches assigned yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {batches.map((batch) => (
                        <Link
                          key={batch.id}
                          to={`${basePath}/batches/${batch.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-50 hover:bg-[#EEF2FF] px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-[#11156B] border border-slate-200 transition-colors"
                        >
                          <Layers className="h-3 w-3 text-[#2638A8]" />
                          {batch.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </div>

          {/* Skills & Expertise */}
          <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF2FF]">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#11156B]">Skills & Expertise</h3>
                  <p className="text-[11px] text-slate-500">Core subjects, technical domains, and training specialties</p>
                </div>
              </div>
              {skillsList.length > 0 && (
                <Badge tone="blue">{skillsList.length} {skillsList.length === 1 ? 'Skill' : 'Skills'}</Badge>
              )}
            </div>

            {skillsList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCE3FA] bg-[#F8FAFF] px-4 py-4 text-xs text-slate-500">
                No skills or expertise added yet.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {skillsList.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF2FF] px-3.5 py-1.5 text-xs font-semibold text-[#11156B] border border-[#DCE3FA] shadow-2xs"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4F6BED]" />
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </Card>

          {/* Trainer Documents */}
          <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
              <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#11156B]">Documents & Verification</h3>
                <p className="text-[11px] text-slate-500">Uploaded identification and credential files</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {TRAINER_DOCUMENT_FIELDS.map((doc) => (
                <div
                  key={doc.key}
                  className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3.5 flex flex-col justify-between gap-2"
                >
                  <span className="text-[11px] font-medium text-slate-500">{doc.label}</span>
                  {trainer[doc.hasKey] ? (
                    isSuperAdmin ? (
                      <button
                        type="button"
                        onClick={() => openDocument(trainer, doc)}
                        className="inline-flex items-center gap-1.5 font-semibold text-[#2638A8] hover:underline cursor-pointer text-left break-all"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        <span>{trainer[doc.nameKey] || 'View Document'}</span>
                      </button>
                    ) : (
                      <span className="font-semibold text-slate-800 break-all">{trainer[doc.nameKey] || 'Uploaded'}</span>
                    )
                  ) : (
                    <span className="font-medium text-slate-400">Not uploaded</span>
                  )}
                </div>
              ))}
            </div>
          </Card>
      </div>
      <AllocateTrainerModal
        trainer={allocateTarget}
        onClose={() => setAllocateTarget(null)}
        onAllocated={() => loadDetails()}
      />

      <Modal
        open={Boolean(docViewer)}
        onClose={closeDocViewer}
        title={docViewer?.title || 'Trainer Document'}
        maxWidth="max-w-4xl"
      >
        {docViewer && (
          <div className="space-y-3">
            {docViewer.mime?.startsWith('image/') ? (
              <img src={docViewer.url} alt={docViewer.title} className="max-h-[70vh] mx-auto rounded-xl border border-[#E2E7FB]" />
            ) : (
              <iframe title={docViewer.title} src={docViewer.url} className="h-[70vh] w-full rounded-xl border border-[#E2E7FB]" />
            )}
            <div className="flex justify-end">
              <Button variant="outline" onClick={closeDocViewer}>Close Preview</Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmStatusTarget)}
        onClose={() => !statusUpdating && setConfirmStatusTarget(null)}
        onConfirm={handleConfirmStatusChange}
        loading={statusUpdating}
        variant={confirmStatusTarget?.nextStatus === 'inactive' ? 'danger' : 'primary'}
        title={confirmStatusTarget?.nextStatus === 'inactive' ? 'Deactivate Trainer' : 'Activate Trainer'}
        message={
          confirmStatusTarget?.nextStatus === 'inactive'
            ? `Are you sure you want to deactivate ${confirmStatusTarget?.trainer?.name}? They will no longer be able to access the trainer portal until reactivated.`
            : `Are you sure you want to activate ${confirmStatusTarget?.trainer?.name}? They will regain access to the trainer portal.`
        }
        confirmLabel={confirmStatusTarget?.nextStatus === 'inactive' ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
}
