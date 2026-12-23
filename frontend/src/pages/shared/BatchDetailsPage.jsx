import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Layers,
  Mail,
  Phone,
  Plus,
  Power,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { ContinuationSchedulePanel } from '../../components/batches/ContinuationSchedulePanel';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage, showApiErrorToast } from '../../utils/formatters';
import { getUpcomingLiveClasses, sortLiveClassesChronologically } from '../../utils/liveClasses';
import { getActiveTimezone, resolveUserTimezone } from '../../utils/timezone';

const WEEK_DAYS = [
  { value: 'Mon', label: 'Monday (Mon)' },
  { value: 'Tue', label: 'Tuesday (Tue)' },
  { value: 'Wed', label: 'Wednesday (Wed)' },
  { value: 'Thu', label: 'Thursday (Thu)' },
  { value: 'Fri', label: 'Friday (Fri)' },
  { value: 'Sat', label: 'Saturday (Sat)' },
  { value: 'Sun', label: 'Sunday (Sun)' },
];

function formatBatchType(batch) {
  if (batch?.batch_type === 'cross_company') return 'Cross-Company Cohort';
  if (batch?.batch_type === 'institution') {
    return batch.institution?.name || 'Institution / Internship';
  }
  return 'Single Company';
}

function formatBatchStatus(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'cancelled' || s === 'inactive') return 'Inactive';
  if (s === 'completed') return 'Completed';
  if (s === 'upcoming') return 'Upcoming';
  return 'Active';
}

function formatTimeDisplay(timeStr) {
  if (!timeStr) return '—';
  const match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return String(timeStr);
  const hours24 = Number(match[1]);
  const minutes = match[2];
  if (Number.isNaN(hours24) || hours24 < 0 || hours24 > 23) return String(timeStr);
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${minutes} ${period}`;
}

function computeDurationLabel(startTime, endTime) {
  if (!startTime || !endTime) return null;
  const startMatch = String(startTime).trim().match(/^(\d{1,2}):(\d{2})/);
  const endMatch = String(endTime).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!startMatch || !endMatch) return null;

  const startMins = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endMins = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  const diff = endMins - startMins;
  if (diff <= 0) return null;

  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs} hr${hrs > 1 ? 's' : ''} ${mins} min${mins > 1 ? 's' : ''}`;
  if (hrs > 0) return `${hrs} hr${hrs > 1 ? 's' : ''}`;
  return `${mins} mins`;
}

function formatPlatform(platform) {
  if (platform === 'google_meet') return 'Google Meet';
  if (platform === 'zoom') return 'Zoom';
  return platform ? String(platform).replace(/_/g, ' ') : '—';
}

export function BatchDetailsPage() {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin';
  const canViewTrainers = isAdmin || user?.role === 'organization' || user?.role === 'student';
  const canViewStudents = isAdmin || user?.role === 'organization' || user?.role === 'trainer';
  const canViewTrainerContacts = isAdmin;
  const canViewStudentContacts = isAdmin || user?.role === 'organization';
  const canViewUserDetails = isAdmin || user?.role === 'organization';

  const basePath =
    user?.role === 'super_admin'
      ? '/super-admin'
      : user?.role === 'organization'
      ? '/organization'
      : user?.role === 'trainer'
      ? '/trainer'
      : '/student';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Edit Batch modal state
  const [editOpen, setEditOpen] = useState(false);
  const [categoryGroups, setCategoryGroups] = useState([]);
  const [editTrainers, setEditTrainers] = useState([]);
  const [editStudents, setEditStudents] = useState([]);
  const [editStudentSearch, setEditStudentSearch] = useState('');
  const [editForm, setEditForm] = useState({
    category_id: '',
    name: '',
    start_date: '',
    end_date: '',
    class_days: ['Mon', 'Wed', 'Fri'],
    start_time: '10:00',
    end_time: '11:30',
    timezone: getActiveTimezone(),
    platform: 'google_meet',
    meeting_url: '',
    max_capacity: '50',
    status: 'active',
    trainer_ids: [],
    student_ids: [],
  });

  // Activate / Deactivate & Delete confirmation dialog state
  const [confirmStatusTarget, setConfirmStatusTarget] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Existing management modals
  const [addStudentsOpen, setAddStudentsOpen] = useState(false);
  const [eligibleStudents, setEligibleStudents] = useState([]);
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [studentQuery, setStudentQuery] = useState('');

  const [assignTrainersOpen, setAssignTrainersOpen] = useState(false);
  const [eligibleTrainers, setEligibleTrainers] = useState([]);
  const [selectedTrainers, setSelectedTrainers] = useState([]);

  const [classModalOpen, setClassModalOpen] = useState(false);
  const [classForm, setClassForm] = useState({
    lesson_id: '',
    trainer_id: '',
    title: '',
    platform: 'google_meet',
    meeting_url: '',
    scheduled_at: '',
    duration_minutes: '60',
    reminder_minutes_before: '15',
  });

  const [adminOverrideModal, setAdminOverrideModal] = useState(null);
  const [adminOverrideForm, setAdminOverrideForm] = useState({
    action: 'reschedule',
    class_date: '',
    start_time: '',
    end_time: '',
    reason: '',
  });

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadBatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: res } = await api.get(`/batches/${batchId}`);
      if (!mountedRef.current) return;
      setData(res);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = showApiErrorToast(err);
      setError(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    loadBatch();
  }, [loadBatch]);

  // Fetch courses & schedule-checked eligible trainers/students while Edit Batch modal is open
  useEffect(() => {
    if (!editOpen || !isAdmin || (!editForm.category_id && !data?.batch?.course_id)) {
      return;
    }
    const params = {
      category_id: editForm.category_id || undefined,
      course_id: !editForm.category_id && data?.batch?.course_id ? data.batch.course_id : undefined,
      exclude_batch_id: data?.batch?.id || undefined,
      start_date: editForm.start_date || undefined,
      end_date: editForm.end_date || undefined,
      class_days: (editForm.class_days || []).join(',') || undefined,
      start_time: editForm.start_time || undefined,
      end_time: editForm.end_time || undefined,
      timezone: editForm.timezone || undefined,
    };
    Promise.all([
      api.get('/instructors', { params }),
      api.get('/batches/eligible-students', { params }),
    ])
      .then(([instRes, studRes]) => {
        setEditTrainers(instRes.data.instructors || []);
        setEditStudents(studRes.data.students || []);
      })
      .catch(() => {});
  }, [
    editOpen,
    isAdmin,
    data?.batch?.id,
    data?.batch?.course_id,
    editForm.category_id,
    editForm.start_date,
    editForm.end_date,
    editForm.class_days,
    editForm.start_time,
    editForm.end_time,
    editForm.timezone,
  ]);

  const openEditModal = async () => {
    if (!data?.batch) return;
    const b = data.batch;
    const currentEnrollments = data.enrollments || [];
    setEditStudentSearch('');
    setEditForm({
      category_id: String(b.course?.category_id || b.course?.category?.id || ''),
      name: b.name || '',
      start_date: b.start_date ? String(b.start_date).slice(0, 10) : new Date().toISOString().slice(0, 10),
      end_date: b.end_date ? String(b.end_date).slice(0, 10) : '',
      class_days: Array.isArray(b.class_days) && b.class_days.length > 0 ? b.class_days : ['Mon', 'Wed', 'Fri'],
      start_time: b.start_time ? String(b.start_time).slice(0, 5) : '10:00',
      end_time: b.end_time ? String(b.end_time).slice(0, 5) : '11:30',
      timezone: b.timezone || resolveUserTimezone(user),
      platform: b.platform || 'google_meet',
      meeting_url: b.meeting_url || '',
      max_capacity: String(b.max_capacity ?? 50),
      status: b.status || 'active',
      trainer_ids: b.trainers?.[0] ? [String(b.trainers[0].id)] : [],
      student_ids: currentEnrollments.map((en) => String(en.user_id)),
    });
    setEditOpen(true);

    if (categoryGroups.length === 0) {
      try {
        const courseRes = await api.get('/courses');
        setCategoryGroups(courseRes.data.category_groups || []);
      } catch {
        // Ignore non-blocking course catalog preload errors
      }
    }
  };

  const toggleEditArr = (field, val) => {
    setEditForm((prev) => ({
      ...prev,
      [field]: prev[field].includes(val) ? prev[field].filter((x) => x !== val) : [...prev[field], val],
    }));
  };

  const handleSaveBatch = async (e) => {
    e.preventDefault();
    if (!editForm.class_days || editForm.class_days.length === 0) {
      toast.error('Please select at least one class day.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...editForm,
        category_id: editForm.category_id ? Number(editForm.category_id) : undefined,
        end_date: editForm.end_date || null,
        meeting_url: editForm.meeting_url?.trim() || null,
        max_capacity: Number(editForm.max_capacity),
        trainer_ids: editForm.trainer_ids.map(Number),
        student_ids: editForm.student_ids.map(Number),
      };
      const { data: res } = await api.put(`/batches/${batchId}`, payload);
      toast.success(res.message || 'Batch updated successfully.');
      setEditOpen(false);
      await loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!confirmStatusTarget) return;
    setStatusUpdating(true);
    try {
      const { batch: targetBatch, nextStatus } = confirmStatusTarget;
      await api.put(`/batches/${targetBatch.id}`, { status: nextStatus });
      toast.success(
        nextStatus === 'active'
          ? `${targetBatch.name} has been activated.`
          : `${targetBatch.name} has been deactivated.`
      );
      setConfirmStatusTarget(null);
      await loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to update batch status.'));
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleDeleteBatch = async () => {
    setDeleting(true);
    try {
      const { data: res } = await api.delete(`/batches/${batchId}`);
      toast.success(res.message || 'Batch deleted successfully.');
      setDeleteOpen(false);
      navigate(`${basePath}/batches`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to delete batch.'));
    } finally {
      setDeleting(false);
    }
  };

  const openStudentsModal = async () => {
    setAddStudentsOpen(true);
    setSelectedStudents([]);
    setStudentQuery('');
    try {
      const { data: sRes } = await api.get('/batches/eligible-students', {
        params: {
          batch_type: data?.batch?.batch_type || 'cross_company',
          course_id: data?.batch?.course_id,
          exclude_batch_id: data?.batch?.id,
        },
      });
      setEligibleStudents(sRes.students || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleBulkAddStudents = async (e) => {
    e.preventDefault();
    if (selectedStudents.length === 0) return;
    setSaving(true);
    try {
      const { data: res } = await api.post(`/batches/${batchId}/students/bulk`, {
        student_ids: selectedStudents.map(Number),
      });
      toast.success(res.message);
      setAddStudentsOpen(false);
      await loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openTrainersModal = async () => {
    setAssignTrainersOpen(true);
    setSelectedTrainers(data?.batch?.trainers?.[0] ? [String(data.batch.trainers[0].id)] : []);
    try {
      const { data: tRes } = await api.get('/instructors', {
        params: {
          course_id: data?.batch?.course_id,
          exclude_batch_id: data?.batch?.id,
        },
      });
      setEligibleTrainers(tRes.instructors || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleSaveTrainers = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: res } = await api.post(`/batches/${batchId}/trainers`, {
        trainer_ids: selectedTrainers.map(Number),
      });
      toast.success(res.message);
      setAssignTrainersOpen(false);
      await loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleScheduleClass = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/live-classes', {
        course_id: data.batch.course_id,
        batch_id: data.batch.id,
        lesson_id: classForm.lesson_id ? Number(classForm.lesson_id) : null,
        trainer_id: classForm.trainer_id ? Number(classForm.trainer_id) : null,
        title: classForm.title,
        platform: classForm.platform,
        meeting_url: classForm.meeting_url,
        scheduled_at: classForm.scheduled_at,
        timezone: data.batch.timezone || getActiveTimezone(),
        duration_minutes: Number(classForm.duration_minutes),
        reminder_minutes_before: Number(classForm.reminder_minutes_before),
      });
      toast.success('Class session scheduled and cohort notified.');
      setClassModalOpen(false);
      await loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleJoinClass = async (session) => {
    try {
      const { data: res } = await api.post(`/live-classes/${session.id}/join`);
      toast.success('Live session opened. Join event recorded.');
      window.open(res.meeting_url, '_blank', 'noopener,noreferrer');
      await loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleAdminScheduleOverride = async (e) => {
    e.preventDefault();
    if (!adminOverrideModal) return;
    setSaving(true);
    try {
      const { data: res } = await api.patch(`/super-admin/meeting-schedules/${adminOverrideModal.id}`, adminOverrideForm);
      toast.success(res.message || 'Schedule override saved.');
      setAdminOverrideModal(null);
      await loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error || 'Batch not found'} onRetry={loadBatch} />;

  const { batch, category_curriculum: catCurriculum, enrollments = [] } = data;
  const trainers = batch.trainers || [];
  const liveClasses = data.live_classes || [];
  const curriculumModules = catCurriculum?.modules?.length
    ? catCurriculum.modules
    : (batch.course?.modules || []).map((m, idx) => ({
        module_number: idx + 1,
        id: m.id,
        title: m.title,
        lessons: m.lessons || [],
      }));
  const allLessons = curriculumModules.flatMap((m) => m.lessons || []);

  const courseTitle = catCurriculum?.category?.name || batch.course?.title || '—';
  const batchDescription = catCurriculum?.category?.description || batch.course?.description || '';
  const batchStatusLabel = formatBatchStatus(batch.status);
  const isInactiveBatch = batch.status === 'cancelled' || batch.status === 'inactive';
  const canDeactivateBatch = batch.status === 'active' || batch.status === 'upcoming';
  const classDays = Array.isArray(batch.class_days) ? batch.class_days : [];
  const durationLabel = computeDurationLabel(batch.start_time, batch.end_time);
  const participatingCompanies = (batch.participating_companies || [])
    .map((c) => c.company_name)
    .filter(Boolean);

  const sortedLiveClasses = sortLiveClassesChronologically(liveClasses);
  const upcomingLiveClasses = getUpcomingLiveClasses(sortedLiveClasses);
  const displayedLiveClasses = upcomingLiveClasses.slice(0, 6);

  const activeSession = sortedLiveClasses.find((lc) => Boolean(lc.access_state?.can_join && lc.meeting_url));
  const nextScheduledSession = upcomingLiveClasses[0] || null;
  const hasMeetingConfigured = Boolean(batch.meeting_url || batch.has_meeting_url);
  const meetingActivationLabel = activeSession
    ? 'Active Now'
    : hasMeetingConfigured
    ? 'Configured (Activates 2h before class)'
    : 'Not Configured';

  return (
    <div className="space-y-6">
      {/* Top Page Header */}
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: `${basePath}/dashboard` },
          { label: user?.role === 'student' ? 'My Batches' : 'Batch Management', to: `${basePath}/batches` },
          { label: batch.name },
        ]}
        backAction={
          <Link
            to={`${basePath}/batches`}
            aria-label="Back to Batch List"
            title="Back to Batch List"
            className="text-[#11156B] hover:text-[#4F6BED] transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
        }
        title="Batch Details"
        subtitle={
          isAdmin || user?.role === 'organization'
            ? `Review batch details, assigned trainers, enrolled students, schedule, and meeting setup for ${batch.name}.`
            : user?.role === 'trainer'
            ? `View batch details, assigned students, curriculum, schedule, and meeting setup for ${batch.name}.`
            : `View batch information, assigned trainer, course curriculum, schedule, and meeting setup for ${batch.name}.`
        }
        actions={
          isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={openEditModal}>
                <Edit3 className="h-4 w-4" /> Edit Batch
              </Button>
              {isInactiveBatch ? (
                <Button
                  variant="primary"
                  onClick={() => setConfirmStatusTarget({ batch, nextStatus: 'active' })}
                >
                  <CheckCircle2 className="h-4 w-4" /> Activate
                </Button>
              ) : canDeactivateBatch ? (
                <Button
                  variant="outline"
                  className="text-amber-700 border-amber-300 hover:bg-amber-50"
                  onClick={() => setConfirmStatusTarget({ batch, nextStatus: 'cancelled' })}
                >
                  <Power className="h-4 w-4" /> Deactivate
                </Button>
              ) : null}
              <Button variant="danger" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            </div>
          ) : null
        }
      />

      {/* A. Batch Header */}
      <Card className="overflow-hidden border-[#DCE3FA] shadow-sm">
        <div className="h-2 bg-gradient-to-r from-[#11156B] via-[#2638A8] to-[#4F6BED]" />
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
            <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-2xl bg-gradient-to-br from-[#11156B] to-[#4F6BED] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Layers className="h-7 w-7" />
            </div>
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl sm:text-2xl font-bold text-[#11156B] truncate">{batch.name}</h2>
                {batch.batch_code && (
                  <span className="inline-flex items-center rounded-lg bg-[#EEF2FF] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#2638A8] border border-[#DCE3FA]">
                    {batch.batch_code}
                  </span>
                )}
                <Badge status={batch.status}>{batchStatusLabel}</Badge>
                <Badge tone="blue">{formatBatchType(batch)}</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs sm:text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                  <span className="font-medium text-[#171A35]">{courseTitle}</span>
                </span>
                {canViewTrainers && (
                  <span className="inline-flex items-center gap-1.5">
                    <UserCheck className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                    <span>{trainers.length} {trainers.length === 1 ? 'Trainer' : 'Trainers'}</span>
                  </span>
                )}
                {canViewStudents && (
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                    <span>{batch.visible_students_count ?? enrollments.length} {(batch.visible_students_count ?? enrollments.length) === 1 ? 'Student' : 'Students'}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Catch-up / Continuation & Reallocation Details (shown above fold when present) */}
      {Array.isArray(data.continuation_assignments) && data.continuation_assignments.length > 0 && (
        <ContinuationSchedulePanel
          items={data.continuation_assignments}
          role={user?.role}
          regularBatchTiming={batch.schedule_summary || `${classDays.join(' / ')} · ${formatTimeDisplay(batch.start_time)} - ${formatTimeDisplay(batch.end_time)}`}
        />
      )}

      {/* B. Batch Information & E. Schedule Information */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* B. Batch Information */}
        <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
            <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#11156B]">Batch Information</h3>
              <p className="text-[11px] text-slate-500">Course mapping, cohort type, and active dates</p>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">Batch Name</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800 break-words">{batch.name}</dd>
            </div>
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">Course</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800 break-words">{courseTitle}</dd>
            </div>
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">Batch Type</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800">{formatBatchType(batch)}</dd>
            </div>
            {batch.max_capacity && (
              <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-slate-500">Capacity</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-800">
                  {canViewStudents
                    ? `${batch.visible_students_count ?? enrollments.length} / ${batch.max_capacity} Students`
                    : `${batch.max_capacity} Seats`}
                </dd>
              </div>
            )}
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">Start Date</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800">
                {batch.start_date ? formatDate(batch.start_date) : '—'}
              </dd>
            </div>
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">End Date</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800">
                {batch.end_date ? formatDate(batch.end_date) : '—'}
              </dd>
            </div>
          </dl>

          {participatingCompanies.length > 0 && (
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5 text-xs">
              <p className="text-[11px] font-medium text-slate-500">Participating Organizations</p>
              <p className="mt-0.5 font-semibold text-slate-800">{participatingCompanies.join(', ')}</p>
            </div>
          )}

          {batchDescription && (
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-3 text-xs">
              <p className="text-[11px] font-medium text-slate-500">Course / Batch Description</p>
              <p className="mt-1 text-slate-700 leading-relaxed whitespace-pre-line">{batchDescription}</p>
            </div>
          )}
        </Card>

        {/* E. Schedule Information */}
        <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#EEF2FF]">
            <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#11156B]">Schedule Information</h3>
              <p className="text-[11px] text-slate-500">Weekly class days, timings, duration, and timezone</p>
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-3 text-xs space-y-2">
            <p className="text-[11px] font-medium text-slate-500">Class Days</p>
            {classDays.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {classDays.map((day) => (
                  <span
                    key={day}
                    className="inline-flex items-center rounded-lg bg-[#EEF2FF] px-2.5 py-1 text-xs font-semibold text-[#11156B] border border-[#DCE3FA]"
                  >
                    {day}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm font-semibold text-slate-700">Not configured</p>
            )}
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">Class Start Time</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800">{formatTimeDisplay(batch.start_time)}</dd>
            </div>
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">Class End Time</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800">{formatTimeDisplay(batch.end_time)}</dd>
            </div>
            {durationLabel && (
              <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-slate-500">Class Duration</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-800">{durationLabel}</dd>
              </div>
            )}
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-slate-500">Timezone</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-800">{batch.timezone || 'Asia/Kolkata'}</dd>
            </div>
          </dl>

          {batch.schedule_summary && (
            <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5 text-xs">
              <p className="text-[11px] font-medium text-slate-500">Schedule Summary</p>
              <p className="mt-0.5 font-semibold text-slate-800">{batch.schedule_summary}</p>
            </div>
          )}
        </Card>
      </div>

      {/* F. Live Class / Meeting Information */}
      <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF2FF]">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
              <Video className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#11156B]">Live Class &amp; Meeting Information</h3>
              <p className="text-[11px] text-slate-500">Configured platform, meeting activation status, and scheduled sessions</p>
            </div>
          </div>
          {isAdmin && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setClassForm({
                  lesson_id: allLessons[0]?.id ? String(allLessons[0].id) : '',
                  trainer_id: trainers[0]?.id ? String(trainers[0].id) : '',
                  title: '',
                  platform: batch.platform || 'google_meet',
                  meeting_url: batch.meeting_url || '',
                  scheduled_at: '',
                  duration_minutes: '60',
                  reminder_minutes_before: '15',
                });
                setClassModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add Class Session
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
          <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Meeting Platform</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-800">{formatPlatform(batch.platform)}</p>
          </div>

          <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Meeting Activation Status</p>
            <div className="mt-1">
              <Badge tone={activeSession ? 'success' : hasMeetingConfigured ? 'blue' : 'neutral'}>
                {meetingActivationLabel}
              </Badge>
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFF] border border-[#EEF2FF] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Meeting Link</p>
            {batch.meeting_url ? (
              <a
                href={batch.meeting_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#2638A8] hover:underline break-all"
              >
                <span className="truncate max-w-[240px]">{batch.meeting_url}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            ) : batch.has_meeting_url ? (
              <p className="mt-0.5 text-sm font-medium text-slate-600">Unlocks 2 hours before class</p>
            ) : (
              <p className="mt-0.5 text-sm font-medium text-slate-500">Not configured</p>
            )}
          </div>
        </div>

        {nextScheduledSession && (
          <div className="rounded-xl bg-[#F5F7FF] border border-[#DCE3FA] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 text-[#11156B]">
              <Calendar className="h-4 w-4 text-[#2638A8] shrink-0" />
              <span>
                Next Scheduled Session: <strong>{nextScheduledSession.title}</strong> on{' '}
                <strong>{formatDate(nextScheduledSession.scheduled_at, true, nextScheduledSession.timezone || batch.timezone || 'Asia/Kolkata')}</strong>
              </span>
            </span>
            {nextScheduledSession.access_state?.can_join && nextScheduledSession.meeting_url && (
              <Button size="sm" onClick={() => handleJoinClass(nextScheduledSession)}>
                <Video className="h-3.5 w-3.5" /> Join Class
              </Button>
            )}
          </div>
        )}

        {liveClasses.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Scheduled Class Sessions ({upcomingLiveClasses.length} Upcoming / {liveClasses.length} Total)
              </p>
              {displayedLiveClasses.length > 0 && (
                <p className="text-[11px] text-slate-500">
                  Showing next {displayedLiveClasses.length} of {upcomingLiveClasses.length} upcoming
                  {displayedLiveClasses.length > 1
                    ? ` · ${formatDate(displayedLiveClasses[0].scheduled_at, false, displayedLiveClasses[0].timezone || batch.timezone || 'Asia/Kolkata')} – ${formatDate(displayedLiveClasses[displayedLiveClasses.length - 1].scheduled_at, false, displayedLiveClasses[displayedLiveClasses.length - 1].timezone || batch.timezone || 'Asia/Kolkata')}`
                    : ` · ${formatDate(displayedLiveClasses[0].scheduled_at, false, displayedLiveClasses[0].timezone || batch.timezone || 'Asia/Kolkata')}`}
                </p>
              )}
            </div>
            {displayedLiveClasses.length === 0 ? (
              <p className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] px-4 py-3 text-xs text-slate-500">
                No upcoming class sessions remaining.
              </p>
            ) : (
            <div className="space-y-2">
              {displayedLiveClasses.map((lc) => {
                const access = lc.access_state || {};
                const canJoin = Boolean(access.can_join && lc.meeting_url);
                const meetingStatus = access.meeting_status || lc.meeting_status || lc.status;

                return (
                  <div
                    key={lc.id}
                    className="rounded-xl border border-[#E2E7FB] bg-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#11156B]">{lc.title}</span>
                        <Badge status={lc.status}>{lc.status}</Badge>
                        {!['completed', 'cancelled', 'holiday'].includes(lc.status) && (
                          <Badge status={meetingStatus}>Link: {meetingStatus}</Badge>
                        )}
                      </div>
                      <p className="text-slate-600">
                        {formatDate(lc.scheduled_at, true, lc.timezone || batch.timezone || 'Asia/Kolkata')}
                        {lc.duration_minutes ? ` · ${lc.duration_minutes} mins` : ''}
                        {lc.platform ? ` · ${formatPlatform(lc.platform)}` : ''}
                        {lc.trainer?.name
                          ? ` · Trainer: ${lc.trainer.name}${lc.trainer.user_code ? ` (${lc.trainer.user_code})` : ''}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!['cancelled', 'holiday', 'completed'].includes(lc.status) && canJoin && (
                        <Button size="sm" onClick={() => handleJoinClass(lc)}>
                          <Video className="h-3.5 w-3.5" /> Join Class
                        </Button>
                      )}
                      {isAdmin && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setAdminOverrideModal(lc);
                            setAdminOverrideForm({
                              action: 'reschedule',
                              class_date: lc.class_date ? String(lc.class_date).slice(0, 10) : '',
                              start_time: '',
                              end_time: '',
                              reason: '',
                            });
                          }}
                        >
                          Manage Schedule
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
        )}
      </Card>

      {/* C. Trainer Information (Super Admin, Organization & Student) */}
      {canViewTrainers && (
        <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF2FF]">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
              <UserCheck className="h-4 w-4" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#11156B]">Trainer Information</h3>
              {trainers.length > 0 && <Badge tone="blue">Assigned</Badge>}
            </div>
          </div>
          {isAdmin && (
            <Button size="sm" variant="outline" onClick={openTrainersModal}>
              <Plus className="h-3.5 w-3.5" /> {trainers.length > 0 ? 'Change Trainer' : 'Assign Trainer'}
            </Button>
          )}
        </div>

        {trainers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCE3FA] bg-[#F8FAFF] px-4 py-4 text-xs text-slate-500">
            No trainer assigned to this batch yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5">
            {trainers.slice(0, 1).map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 flex flex-col justify-between gap-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    {canViewTrainerContacts ? (
                      <Link
                        to={`${basePath}/trainers/${t.id}`}
                        className="text-sm font-bold text-[#11156B] hover:text-[#2638A8] hover:underline"
                      >
                        {t.name}
                      </Link>
                    ) : (
                      <p className="text-sm font-bold text-[#11156B]">{t.name}</p>
                    )}
                    {t.user_code && (
                      <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#2638A8]">
                        Trainer ID: {t.user_code}
                      </p>
                    )}
                  </div>
                  <Badge tone="navy">Trainer</Badge>
                </div>

                {canViewTrainerContacts && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600 pt-1 border-t border-[#E8EDFC]">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Mail className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                      <span className="truncate">{t.email || '—'}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                      <span>{t.phone || '—'}</span>
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      )}

      {/* D. Student Information (Super Admin, Organization & Trainer) */}
      {canViewStudents && (
      <Card className="p-5 sm:p-6 border-[#E2E7FB] shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF2FF]">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] text-[#2638A8] flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#11156B]">Student Information</h3>
              <Badge tone="blue">Total Students: {batch.visible_students_count ?? enrollments.length}</Badge>
            </div>
          </div>
          {isAdmin && (
            <Button size="sm" onClick={openStudentsModal}>
              <UserPlus className="h-3.5 w-3.5" /> Add Students
            </Button>
          )}
        </div>

        {enrollments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCE3FA] bg-[#F8FAFF] px-4 py-4 text-xs text-slate-500">
            No students enrolled in this batch yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E2E7FB]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Student ID</th>
                  <th className="px-4 py-3 font-semibold">Student Name</th>
                  {canViewStudentContacts && (
                    <>
                      <th className="px-4 py-3 font-semibold">Email</th>
                      <th className="px-4 py-3 font-semibold">Phone Number</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                    </>
                  )}
                  {canViewUserDetails && <th className="px-4 py-3 font-semibold text-right">Details</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE] bg-white">
                {enrollments.map((en) => {
                  const student = en.user || {};
                  return (
                    <tr key={en.id} className="hover:bg-[#F8FAFF]">
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold text-[#2638A8] whitespace-nowrap">
                        {student.user_code || '—'}
                      </td>
                      <td className="px-4 py-3 font-bold text-[#11156B] whitespace-nowrap">
                        {student.name || '—'}
                      </td>
                      {canViewStudentContacts && (
                        <>
                          <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                            {student.email || 'Protected (Org Private)'}
                          </td>
                          <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                            {student.phone || 'Protected (Org Private)'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <Badge status={en.status}>{en.status}</Badge>
                          </td>
                        </>
                      )}
                      {canViewUserDetails && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {student.id ? (
                            <Link
                              to={`${basePath}/students/${student.id}`}
                              aria-label={`View details for ${student.name || 'student'}`}
                              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[#d7defa] bg-white px-2.5 text-xs font-semibold text-[#2638A8] transition-all duration-150 hover:border-[#4F6BED] hover:bg-[#F5F7FF] hover:text-[#11156B]"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                              <span>View</span>
                            </Link>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}

      {/* Edit Batch Modal */}
      <Modal
        open={editOpen}
        onClose={() => !saving && setEditOpen(false)}
        title={`Edit Batch — ${batch.batch_code}`}
        subtitle="Update batch details, schedule, trainers, or enrolled students."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveBatch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Batch Name"
              placeholder="Enter batch name"
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              required
            />
            <Select
              label="Course"
              value={editForm.category_id}
              onChange={(e) =>
                setEditForm((prev) => ({
                  ...prev,
                  category_id: e.target.value,
                  trainer_ids: [],
                  student_ids: [],
                }))
              }
              required
            >
              {categoryGroups.length === 0 && (
                <option value={editForm.category_id}>{courseTitle}</option>
              )}
              {categoryGroups.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Start Date"
              type="date"
              value={editForm.start_date}
              onChange={(e) => setEditForm({ ...editForm, start_date: e.target.value })}
              required
            />
            <Input
              label="End Date"
              type="date"
              value={editForm.end_date}
              onChange={(e) => setEditForm({ ...editForm, end_date: e.target.value })}
            />
            <Input
              label="Max Capacity"
              type="number"
              min="1"
              placeholder="e.g. 50"
              value={editForm.max_capacity}
              onChange={(e) => setEditForm({ ...editForm, max_capacity: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input
              label="Start Time"
              type="time"
              value={editForm.start_time}
              onChange={(e) => setEditForm({ ...editForm, start_time: e.target.value })}
              required
            />
            <Input
              label="End Time"
              type="time"
              value={editForm.end_time}
              onChange={(e) => setEditForm({ ...editForm, end_time: e.target.value })}
              required
            />
            <Select
              label="Live Platform"
              value={editForm.platform}
              onChange={(e) => setEditForm({ ...editForm, platform: e.target.value })}
              required
            >
              <option value="zoom">Zoom</option>
              <option value="google_meet">Google Meet</option>
            </Select>
            <Select
              label="Batch Status"
              value={editForm.status}
              onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
              required
            >
              <option value="active">Active</option>
              <option value="upcoming">Upcoming</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Inactive / Cancelled</option>
            </Select>
          </div>

          <Input
            label="Class Meeting Link"
            placeholder="https://zoom.us/j/... or https://meet.google.com/..."
            value={editForm.meeting_url}
            onChange={(e) => setEditForm({ ...editForm, meeting_url: e.target.value })}
          />

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1.5">Class Days (Monday to Sunday)</label>
            <div className="flex flex-wrap gap-2">
              {WEEK_DAYS.map((day) => (
                <button
                  key={day.value}
                  type="button"
                  onClick={() => toggleEditArr('class_days', day.value)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold border cursor-pointer ${
                    editForm.class_days.includes(day.value)
                      ? 'bg-[#2638A8] text-white border-[#2638A8]'
                      : 'bg-white text-slate-600 border-[#d8dff8]'
                  }`}
                >
                  {day.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1">Course-Eligible Trainer (Select One)</label>
            <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] bg-[#F8FAFF] p-2.5 space-y-1">
              {editTrainers.length === 0 ? (
                <p className="text-xs text-slate-500">No trainers mapped to this course yet.</p>
              ) : (
                editTrainers.map((t) => (
                  <label
                    key={t.id}
                    className={`flex items-start justify-between gap-2 text-xs rounded-lg px-2 py-1 cursor-pointer ${
                      t.has_schedule_conflict ? 'bg-rose-50/80 border border-rose-200' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="radio"
                        name="edit_batch_trainer"
                        checked={editForm.trainer_ids.includes(String(t.id))}
                        onChange={() => {
                          if (t.has_schedule_conflict && !editForm.trainer_ids.includes(String(t.id))) {
                            toast.error(t.conflict_message || 'Already scheduled at the same time.');
                            return;
                          }
                          setEditForm((prev) => ({ ...prev, trainer_ids: [String(t.id)] }));
                        }}
                      />
                      <span className="font-semibold text-[#11156B]">{t.name} ({t.user_code})</span>
                    </span>
                    {t.has_schedule_conflict && (
                      <span className="text-[10px] font-semibold text-rose-700 shrink-0" title={t.conflict_message}>
                        Schedule conflict
                      </span>
                    )}
                  </label>
                ))
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1">Enroll Students</label>
            <Input
              placeholder="Search student name, ID, or organization..."
              value={editStudentSearch}
              onChange={(e) => setEditStudentSearch(e.target.value)}
              className="mb-2"
            />
            <div className="max-h-36 overflow-y-auto rounded-xl border border-[#d8dff8] bg-[#F8FAFF] p-2.5 space-y-1">
              {editStudents
                .filter(
                  (s) =>
                    !editStudentSearch.trim() ||
                    `${s.name} ${s.user_code} ${s.company?.company_name || ''}`
                      .toLowerCase()
                      .includes(editStudentSearch.trim().toLowerCase())
                )
                .map((s) => (
                  <label
                    key={s.id}
                    className={`flex items-start justify-between gap-2 text-xs rounded-lg px-2 py-1 cursor-pointer ${
                      s.has_schedule_conflict ? 'bg-rose-50/80 border border-rose-200' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={editForm.student_ids.includes(String(s.id))}
                        onChange={() => {
                          if (s.has_schedule_conflict && !editForm.student_ids.includes(String(s.id))) {
                            toast.error(s.conflict_message || 'Already enrolled at the same time.');
                            return;
                          }
                          toggleEditArr('student_ids', String(s.id));
                        }}
                      />
                      <span className="font-semibold text-[#11156B]">{s.name} ({s.user_code})</span>
                    </span>
                    {s.has_schedule_conflict && (
                      <span className="text-[10px] font-semibold text-rose-700 shrink-0" title={s.conflict_message}>
                        Schedule conflict
                      </span>
                    )}
                  </label>
                ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Batch Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Trainer Modal */}
      <Modal open={assignTrainersOpen} onClose={() => setAssignTrainersOpen(false)} title="Assign Batch Trainer">
        <form onSubmit={handleSaveTrainers} className="space-y-4">
          <div className="max-h-56 overflow-y-auto rounded-xl border border-[#d8dff8] p-3 space-y-1.5 bg-[#F8FAFF]">
            {eligibleTrainers.map((t) => (
              <label
                key={t.id}
                className={`flex items-center justify-between gap-2 text-xs rounded-lg px-2 py-1 cursor-pointer ${
                  t.has_schedule_conflict ? 'bg-rose-50/80 border border-rose-200' : ''
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="radio"
                    name="assign_batch_trainer"
                    checked={selectedTrainers.includes(String(t.id))}
                    onChange={() => {
                      const id = String(t.id);
                      if (t.has_schedule_conflict && !selectedTrainers.includes(id)) {
                        toast.error(t.conflict_message || 'Already scheduled in another batch at the same time.');
                        return;
                      }
                      setSelectedTrainers([id]);
                    }}
                  />
                  <span className="font-semibold text-[#11156B]">{t.name} ({t.user_code})</span>
                </span>
                {t.has_schedule_conflict && (
                  <span className="text-[10px] font-semibold text-rose-700 shrink-0" title={t.conflict_message}>
                    Same time batch
                  </span>
                )}
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAssignTrainersOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving} disabled={selectedTrainers.length === 0}>Save Trainer</Button>
          </div>
        </form>
      </Modal>

      {/* Add Multiple Students Modal */}
      <Modal open={addStudentsOpen} onClose={() => setAddStudentsOpen(false)} title="Add Multiple Students to Batch" maxWidth="max-w-xl">
        <form onSubmit={handleBulkAddStudents} className="space-y-3.5">
          <Input placeholder="Filter student name, ID, or company..." value={studentQuery} onChange={(e) => setStudentQuery(e.target.value)} />
          <div className="max-h-60 overflow-y-auto rounded-xl border border-[#E2E7FB] p-3 space-y-1.5 bg-[#F8FAFF]">
            {eligibleStudents
              .filter((s) => !studentQuery || `${s.name} ${s.user_code} ${s.company?.company_name}`.toLowerCase().includes(studentQuery.toLowerCase()))
              .map((s) => (
                <label
                  key={s.id}
                  className={`flex items-center justify-between gap-2 text-xs rounded-lg px-2 py-1 cursor-pointer ${
                    s.has_schedule_conflict ? 'bg-rose-50/80 border border-rose-200' : ''
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedStudents.includes(String(s.id))}
                      onChange={() => {
                        const val = String(s.id);
                        if (s.has_schedule_conflict && !selectedStudents.includes(val)) {
                          toast.error(s.conflict_message || 'Already scheduled in another batch at the same time.');
                          return;
                        }
                        setSelectedStudents((p) => (p.includes(val) ? p.filter((x) => x !== val) : [...p, val]));
                      }}
                    />
                    <span className="font-semibold text-[#11156B]">{s.name}</span>
                    <span className="text-slate-500">({s.user_code}{s.company?.company_name ? ` · ${s.company.company_name}` : ''})</span>
                  </span>
                  {s.has_schedule_conflict && (
                    <span className="text-[10px] font-semibold text-rose-700 shrink-0" title={s.conflict_message}>
                      Same time batch
                    </span>
                  )}
                </label>
              ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAddStudentsOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Add Selected ({selectedStudents.length})</Button>
          </div>
        </form>
      </Modal>

      {/* Schedule Live Class Session Modal */}
      <Modal open={classModalOpen} onClose={() => setClassModalOpen(false)} title="Schedule Live Class Session" maxWidth="max-w-lg">
        <form onSubmit={handleScheduleClass} className="space-y-3.5">
          <Input label="Session Title" placeholder="Enter session title" value={classForm.title} onChange={(e) => setClassForm({ ...classForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Topic / Lesson" value={classForm.lesson_id} onChange={(e) => setClassForm({ ...classForm, lesson_id: e.target.value })}>
              <option value="">General Session</option>
              {allLessons.map((l) => (
                <option key={l.id} value={l.id}>{l.day_number ? `Day ${l.day_number}: ` : ''}{l.title}</option>
              ))}
            </Select>
            <Select label="Trainer" value={classForm.trainer_id} onChange={(e) => setClassForm({ ...classForm, trainer_id: e.target.value })}>
              {trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Platform" value={classForm.platform} onChange={(e) => setClassForm({ ...classForm, platform: e.target.value })} required>
              <option value="zoom">Zoom</option>
              <option value="google_meet">Google Meet</option>
            </Select>
            <Input label="Start Date & Time" type="datetime-local" value={classForm.scheduled_at} onChange={(e) => setClassForm({ ...classForm, scheduled_at: e.target.value })} required />
          </div>
          <Input label="Unique Session Meeting Link" placeholder="https://meet.google.com/xxx-yyyy-zzz" value={classForm.meeting_url} onChange={(e) => setClassForm({ ...classForm, meeting_url: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Duration (Minutes)" type="number" min="15" placeholder="e.g. 90" value={classForm.duration_minutes} onChange={(e) => setClassForm({ ...classForm, duration_minutes: e.target.value })} />
            <Input label="Reminder Lead (Minutes)" type="number" min="5" placeholder="e.g. 15" value={classForm.reminder_minutes_before} onChange={(e) => setClassForm({ ...classForm, reminder_minutes_before: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setClassModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Schedule Session</Button>
          </div>
        </form>
      </Modal>

      {/* Manage Meeting Schedule Override Modal */}
      <Modal open={Boolean(adminOverrideModal)} onClose={() => setAdminOverrideModal(null)} title="Manage Meeting Schedule Override">
        <form onSubmit={handleAdminScheduleOverride} className="space-y-3.5">
          <Select label="Action" value={adminOverrideForm.action} onChange={(e) => setAdminOverrideForm({ ...adminOverrideForm, action: e.target.value })} required>
            <option value="reschedule">Reschedule One-Day Timing</option>
            <option value="cancel">Cancel Session</option>
            <option value="restore">Restore Original Batch Schedule</option>
          </Select>
          {adminOverrideForm.action === 'reschedule' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input label="Date" type="date" value={adminOverrideForm.class_date} onChange={(e) => setAdminOverrideForm({ ...adminOverrideForm, class_date: e.target.value })} required />
              <Input label="Start Time" type="time" value={adminOverrideForm.start_time} onChange={(e) => setAdminOverrideForm({ ...adminOverrideForm, start_time: e.target.value })} required />
              <Input label="End Time" type="time" value={adminOverrideForm.end_time} onChange={(e) => setAdminOverrideForm({ ...adminOverrideForm, end_time: e.target.value })} required />
            </div>
          )}
          <Textarea label="Reason / Notes" rows={2} placeholder="Enter reason or notes for this override" value={adminOverrideForm.reason} onChange={(e) => setAdminOverrideForm({ ...adminOverrideForm, reason: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAdminOverrideModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Apply Override</Button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(confirmStatusTarget)}
        onClose={() => !statusUpdating && setConfirmStatusTarget(null)}
        onConfirm={handleConfirmStatusChange}
        loading={statusUpdating}
        variant={confirmStatusTarget?.nextStatus === 'active' ? 'primary' : 'danger'}
        title={confirmStatusTarget?.nextStatus === 'active' ? 'Activate Batch' : 'Deactivate Batch'}
        message={
          confirmStatusTarget?.nextStatus === 'active'
            ? `Are you sure you want to activate "${confirmStatusTarget?.batch?.name}"? Its scheduled classes and enrollments will become active again.`
            : `Are you sure you want to deactivate "${confirmStatusTarget?.batch?.name}"? Scheduled upcoming sessions will stop and trainer/student schedule slots will be freed.`
        }
        confirmLabel={confirmStatusTarget?.nextStatus === 'active' ? 'Activate' : 'Deactivate'}
      />

      {/* Delete Batch Confirmation Dialog */}
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => !deleting && setDeleteOpen(false)}
        onConfirm={handleDeleteBatch}
        loading={deleting}
        variant="danger"
        title="Delete Batch"
        confirmLabel="Delete Batch"
        message={`Are you sure you want to delete "${batch.name}" (${batch.batch_code})? This will remove its scheduled sessions, batch notes, and group chat, and unlink enrolled students from this batch.`}
      />
    </div>
  );
}
