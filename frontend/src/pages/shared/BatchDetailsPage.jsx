import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FileText,
  Layers,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Star,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { PollComposer, PollMessageCard } from '../../components/chat/PollCard';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';
import { getActiveTimezone } from '../../utils/timezone';

export function BatchDetailsPage() {
  const { batchId } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin';
  const canTeach = isAdmin || user?.role === 'trainer';
  const isStudent = user?.role === 'student';

  const basePath =
    user?.role === 'super_admin'
      ? '/super-admin'
      : user?.role === 'vendor'
      ? '/vendor'
      : user?.role === 'trainer'
      ? '/trainer'
      : '/student';

  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Modals & action states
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
    platform: 'zoom',
    meeting_url: '',
    scheduled_at: '',
    duration_minutes: '60',
    reminder_minutes_before: '15',
  });

  const [sessionStatusModal, setSessionStatusModal] = useState(null);
  const [sessionStatusForm, setSessionStatusForm] = useState({
    status: 'holiday',
    scheduled_at: '',
    cancellation_reason: '',
    replacement_scheduled_at: '',
  });

  const [completeModal, setCompleteModal] = useState(null);
  const [completeRecords, setCompleteRecords] = useState([]);
  const [completeForm, setCompleteForm] = useState({
    mark_topic_completed: true,
    session_notes: '',
    note_title: '',
    note_content: '',
    task_title: '',
    task_description: '',
    task_due_date: '',
  });

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    instructions: '',
    lesson_id: '',
    submission_type: 'text',
    due_date: '',
    max_marks: '100',
    assigned_student_ids: [],
  });

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteForm, setNoteForm] = useState({ title: '', content: '', resource_url: '', lesson_id: '', file: null });
  const [noteViewer, setNoteViewer] = useState(null);
  const [activeCurriculumLesson, setActiveCurriculumLesson] = useState(null);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [chatType, setChatType] = useState('message');
  const [chatFile, setChatFile] = useState(null);
  const [showPollComposer, setShowPollComposer] = useState(false);

  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ from_date: '', to_date: '', reason: '' });

  const [replaceModalOpen, setReplaceModalOpen] = useState(false);
  const [replaceForm, setReplaceForm] = useState({
    original_trainer_id: '',
    replacement_trainer_id: '',
    live_class_id: '',
    start_date: '',
    end_date: '',
    reason: '',
  });

  const [adminOverrideModal, setAdminOverrideModal] = useState(null);
  const [adminOverrideForm, setAdminOverrideForm] = useState({
    action: 'reschedule',
    class_date: '',
    start_time: '',
    end_time: '',
    reason: '',
  });

  const [fbForm, setFbForm] = useState({ course_rating: '5', trainer_rating: '5', experience_rating: '5', comments: '' });

  const loadBatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: res } = await api.get(`/batches/${batchId}`);
      setData(res);
      if (res.discussion?.id) {
        const msgRes = await api.get(`/discussions/${res.discussion.id}/messages`);
        setChatMessages(msgRes.data.messages || []);
      }
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    loadBatch();
  }, [loadBatch]);

  // Real-time chat polling when Batch Group Chat tab is open
  useEffect(() => {
    if (tab !== 'chat' || !data?.discussion?.id) return undefined;
    const id = setInterval(() => {
      api.get(`/discussions/${data.discussion.id}/messages`).then(({ data: mRes }) => {
        setChatMessages(mRes.messages || []);
      }).catch(() => {});
    }, 5000);
    return () => clearInterval(id);
  }, [tab, data?.discussion?.id]);

  const openStudentsModal = async () => {
    setAddStudentsOpen(true);
    setSelectedStudents([]);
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
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openTrainersModal = async () => {
    setAssignTrainersOpen(true);
    setSelectedTrainers((data?.batch?.trainers || []).map((t) => String(t.id)));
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
      loadBatch();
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
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSessionStatusUpdate = async (e) => {
    e.preventDefault();
    if (!sessionStatusModal) return;
    setSaving(true);
    try {
      await api.patch(`/live-classes/${sessionStatusModal.id}/status`, sessionStatusForm);
      toast.success('Session status updated and participants notified.');
      setSessionStatusModal(null);
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openCompleteWorkflow = async (session) => {
    setCompleteModal(session);
    try {
      const { data: attRes } = await api.get(`/live-classes/${session.id}/attendance`);
      setCompleteRecords((attRes.roster || []).map((r) => ({
        ...r,
        status: !r.status || r.status === 'joined_pending' ? 'present' : r.status,
      })));
    } catch {
      setCompleteRecords((data.enrollments || []).map((en) => ({
        student_id: en.user_id,
        user_code: en.user?.user_code,
        name: en.user?.name,
        status: 'present',
        remarks: '',
      })));
    }
  };

  const handleCompleteSession = async (e) => {
    e.preventDefault();
    if (!completeModal) return;
    setSaving(true);
    try {
      const { data: res } = await api.post(`/live-classes/${completeModal.id}/class-update`, {
        records: completeRecords.map((r) => ({ student_id: r.student_id, status: r.status, remarks: r.remarks })),
        ...completeForm,
      });
      toast.success(res.message);
      setCompleteModal(null);
      loadBatch();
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
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/daily-tasks', {
        course_id: data.batch.course_id,
        batch_id: data.batch.id,
        lesson_id: taskForm.lesson_id ? Number(taskForm.lesson_id) : null,
        title: taskForm.title,
        description: taskForm.description,
        instructions: taskForm.instructions,
        submission_type: taskForm.submission_type,
        due_date: taskForm.due_date || null,
        max_marks: Number(taskForm.max_marks),
        assigned_student_ids: taskForm.assigned_student_ids.length > 0 ? taskForm.assigned_student_ids.map(Number) : null,
      });
      toast.success('Batch task created.');
      setTaskModalOpen(false);
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleShareNote = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('batch_id', data.batch.id);
      fd.append('title', noteForm.title);
      if (noteForm.content) fd.append('content', noteForm.content);
      if (noteForm.resource_url) fd.append('resource_url', noteForm.resource_url);
      if (noteForm.lesson_id) fd.append('lesson_id', noteForm.lesson_id);
      if (noteForm.file) fd.append('file', noteForm.file);
      await api.post('/batch-notes', fd);
      toast.success('Batch note shared.');
      setNoteModalOpen(false);
      setNoteForm({ title: '', content: '', resource_url: '', lesson_id: '', file: null });
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const previewBlobViewOnly = async (urlPath, title, fallbackMime = 'application/pdf', fallbackContent = '') => {
    try {
      const res = await api.get(urlPath, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || fallbackMime;
      if (mime.startsWith('text/')) {
        const textContent = await res.data.text();
        setNoteViewer({ title, url: null, mime, textContent });
        return;
      }
      const url = URL.createObjectURL(res.data);
      setNoteViewer({ title, url, mime, content: fallbackContent });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open document in view-only mode.'));
    }
  };

  const previewNoteFile = (note) => previewBlobViewOnly(`/batch-notes/${note.id}/view`, note.title, note.file_mime || 'application/pdf', note.content);
  const previewLessonDoc = (lesson) => previewBlobViewOnly(`/lessons/${lesson.id}/resource`, lesson.title, 'application/pdf');
  const previewChatAttachment = (msg) => previewBlobViewOnly(`/discussion-messages/${msg.id}/attachment`, msg.attachment_name || 'Shared Summary Document', 'text/plain');

  const sendChat = async (e) => {
    e.preventDefault();
    if (!data?.discussion?.id || (!chatText.trim() && !chatFile)) return;
    try {
      const fd = new FormData();
      if (chatText.trim()) fd.append('body', chatText.trim());
      fd.append('message_type', chatType);
      if (chatFile) fd.append('attachment', chatFile);
      const { data: res } = await api.post(`/discussions/${data.discussion.id}/messages`, fd);
      setChatMessages((p) => [
        ...p,
        res.message,
        ...(res.bot_message ? [res.bot_message] : []),
      ]);
      setChatText('');
      setChatFile(null);
      if (res.schedule_updated) {
        toast.success('Schedule updated automatically via chatbot.');
        loadBatch();
      }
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
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateChatPoll = async (pollPayload) => {
    if (!data?.discussion?.id) return;
    setSaving(true);
    try {
      const { data: res } = await api.post(`/discussions/${data.discussion.id}/messages`, {
        message_type: 'poll',
        ...pollPayload,
      });
      setChatMessages((p) => [...p, res.message]);
      setShowPollComposer(false);
      toast.success('Poll posted to batch group chat.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleVoteChatPoll = async (messageId, optionId) => {
    try {
      const { data: res } = await api.post(`/discussion-messages/${messageId}/vote`, { option_id: optionId });
      setChatMessages((p) => p.map((m) => (m.id === messageId ? res.message : m)));
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const submitStudentLeave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: res } = await api.post('/student-leaves', {
        batch_id: data.batch.id,
        ...leaveForm,
      });
      toast.success(res.message);
      setLeaveModalOpen(false);
      setLeaveForm({ from_date: '', to_date: '', reason: '' });
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const reviewLeave = async (leaveId, status) => {
    try {
      const { data: res } = await api.patch(`/student-leaves/${leaveId}/review`, { status });
      toast.success(res.message);
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const openReplacementModal = async () => {
    setReplaceModalOpen(true);
    setReplaceForm({
      original_trainer_id: data.batch.trainers?.[0]?.id ? String(data.batch.trainers[0].id) : '',
      replacement_trainer_id: '',
      live_class_id: '',
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date().toISOString().slice(0, 10),
      reason: '',
    });
    try {
      const { data: tRes } = await api.get('/instructors', { params: { course_id: data.batch.course_id } });
      setEligibleTrainers(tRes.instructors || []);
    } catch {
      setEligibleTrainers([]);
    }
  };

  const submitReplacement = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: res } = await api.post('/trainer-replacements', {
        batch_id: data.batch.id,
        original_trainer_id: Number(replaceForm.original_trainer_id),
        replacement_trainer_id: Number(replaceForm.replacement_trainer_id),
        live_class_id: replaceForm.live_class_id ? Number(replaceForm.live_class_id) : null,
        start_date: replaceForm.live_class_id ? null : replaceForm.start_date,
        end_date: replaceForm.live_class_id ? null : replaceForm.end_date,
        reason: replaceForm.reason,
      });
      toast.success(res.message);
      setReplaceModalOpen(false);
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitFeedback = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: res } = await api.post('/course-feedback', {
        course_id: data.batch.course_id,
        batch_id: data.batch.id,
        course_rating: Number(fbForm.course_rating),
        trainer_rating: Number(fbForm.trainer_rating),
        experience_rating: Number(fbForm.experience_rating),
        comments: fbForm.comments,
      });
      toast.success(res.message);
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmClassUpdate = async (updateId) => {
    try {
      const { data: res } = await api.patch(`/super-admin/class-updates/${updateId}/confirm`, {
        action: 'confirm',
        mark_topic_completed: true,
      });
      toast.success(res.message || 'Class update confirmed and lesson progress unlocked.');
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const shareCertificate = async (certId) => {
    try {
      const { data: res } = await api.post(`/vendor/certificates/${certId}/share`);
      toast.success(res.message || 'Certificate shared with student.');
      loadBatch();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error || 'Batch not found'} onRetry={loadBatch} />;

  const { batch, category_curriculum: catCurriculum, progress_summary: summary, enrollments, student_breakdown: breakdown } = data;
  const curriculumModules = catCurriculum?.modules?.length
    ? catCurriculum.modules
    : (batch.course?.modules || []).map((m, idx) => ({
        module_number: idx + 1,
        id: m.id,
        title: m.title,
        description: m.description,
        duration_days: 0,
        lessons: m.lessons || [],
      }));
  const allLessons = curriculumModules.flatMap((m) =>
    (m.lessons || []).map((l) => ({
      ...l,
      moduleTitle: `Module ${m.module_number} — ${m.title}`,
    }))
  );
  const selectedLesson =
    (activeCurriculumLesson && allLessons.find((l) => Number(l.id) === Number(activeCurriculumLesson.id)))
    || allLessons.find((l) => !l.locked && !l.is_completed)
    || allLessons.find((l) => !l.locked)
    || allLessons[0]
    || null;

  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'students', label: `Students (${enrollments?.length || 0})` },
    { key: 'trainers', label: `Trainers (${batch.trainers?.length || 0})` },
    { key: 'curriculum', label: `Course Curriculum (${allLessons.length})` },
    { key: 'schedule', label: `Class Schedule (${data.live_classes?.length || 0})` },
    ...(!isStudent ? [{ key: 'class_updates', label: `Class Updates (${data.class_updates?.length || 0})` }] : []),
    { key: 'attendance', label: 'Attendance' },
    { key: 'tasks', label: `Tasks (${data.daily_tasks?.length || 0})` },
    { key: 'notes', label: `Notes & Resources (${data.batch_notes?.length || 0})` },
    { key: 'chat', label: 'Batch Group Chat' },
    { key: 'progress', label: 'Student Progress' },
    { key: 'marks', label: 'Marks' },
    { key: 'leaves', label: `Leave Requests (${data.student_leaves?.length || 0})` },
    { key: 'replacement', label: `Trainer Replacement (${data.trainer_replacements?.length || 0})` },
    { key: 'feedback', label: `Feedback (${data.feedback?.length || 0})` },
    { key: 'certificates', label: `Certificates (${data.certificates?.length || 0})` },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: 'Batches', to: `${basePath}/batches` }, { label: batch.name }]}
        title={`${batch.name} (${batch.batch_code})`}
        subtitle={`${catCurriculum?.category?.name || batch.course?.title || ''}${curriculumModules.length > 0 ? ` · ${curriculumModules.map((m) => m.title).join(', ')}` : ''} · ${batch.schedule_summary || ''}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to={`${basePath}/batches`}><Button variant="outline" size="sm"><ArrowLeft className="h-4 w-4" /> All Batches</Button></Link>
            {isAdmin && (
              <Button size="sm" variant="outline" onClick={() => api.post('/live-classes/send-reminders').then((r) => toast.success(r.data.message)).catch(() => {})}>
                <Bell className="h-3.5 w-3.5" /> Run Reminders
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={loadBatch}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
          </div>
        }
      />

      <Tabs items={tabs} activeKey={tab} onChange={setTab} />

      {/* 1. OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Planned Classes', val: summary.planned_classes },
              { label: 'Completed Classes', val: summary.completed_classes },
              { label: 'Upcoming Classes', val: summary.upcoming_classes },
              { label: 'Holidays / Cancelled', val: summary.cancelled_holiday_classes },
              { label: 'Topics Completed', val: `${summary.completed_topics} / ${summary.total_topics}` },
              { label: 'Avg Student Progress', val: `${summary.average_student_progress}%` },
            ].map((stat) => (
              <Card key={stat.label} className="p-4">
                <p className="text-[11px] font-semibold text-slate-500">{stat.label}</p>
                <p className="mt-1 font-display text-xl font-extrabold text-[#11156B]">{stat.val}</p>
              </Card>
            ))}
          </div>

          <Card className="p-5 space-y-3">
            <ProgressBar value={summary.course_completion_percent} label={`Overall Batch Course Completion (${summary.course_completion_percent}%)`} />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2 border-t border-[#EDF1FE]">
              <div><span className="text-slate-500">Start Date:</span> <strong className="text-[#11156B]">{formatDate(batch.start_date)}</strong></div>
              <div><span className="text-slate-500">Time Zone:</span> <strong>{batch.timezone || 'Asia/Kolkata'}</strong></div>
              <div><span className="text-slate-500">Participating Companies:</span> <strong>{batch.participating_companies?.map((c) => c.company_name).join(', ')}</strong></div>
            </div>
          </Card>
        </div>
      )}

      {/* 2. STUDENTS */}
      {tab === 'students' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#11156B] flex items-center gap-2"><Users className="h-4 w-4 text-[#2638A8]" /> Batch Students Roster</h3>
            {isAdmin && <Button size="sm" onClick={openStudentsModal}><UserPlus className="h-3.5 w-3.5" /> Add Students</Button>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-2.5">Student ID & Name</th>
                  <th className="px-4 py-2.5">Company</th>
                  <th className="px-4 py-2.5">Progress</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {(enrollments || []).map((en) => (
                  <tr key={en.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-bold text-[#11156B]">{en.user?.name}</p>
                      <p className="font-mono text-[11px] text-[#2638A8]">
                        {en.user?.user_code}
                        {en.user?.email ? ` · ${en.user.email}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">{en.company?.company_name}</td>
                    <td className="px-4 py-2.5 w-44"><ProgressBar value={en.progress_percent} /></td>
                    <td className="px-4 py-2.5"><Badge status={en.status}>{en.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 3. TRAINERS */}
      {tab === 'trainers' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#11156B]">Assigned Qualified Trainers</h3>
            {isAdmin && <Button size="sm" onClick={openTrainersModal}><Plus className="h-3.5 w-3.5" /> Assign Trainers</Button>}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(batch.trainers || []).map((t) => (
              <div key={t.id} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 flex items-center justify-between">
                <div>
                  <p className="font-bold text-[#11156B]">{t.name} <span className="font-mono text-xs text-[#2638A8]">({t.user_code})</span></p>
                  <p className="text-xs text-slate-500">{t.email ? `${t.email} · ` : ''}{t.expertise || 'Course Trainer'}</p>
                </div>
                <Badge tone="navy">{t.pivot?.is_primary ? 'Primary Trainer' : 'Co-Trainer'}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 4. COURSE CURRICULUM (CATEGORY SIDEBAR + SEQUENTIAL TOPICS + VIEW-ONLY MATERIALS) */}
      {tab === 'curriculum' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <Card className="p-5 sm:p-6 space-y-4">
              {!selectedLesson ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No daily lessons have been added under this category yet.
                </div>
              ) : selectedLesson.locked ? (
                <div className="py-12 text-center space-y-3">
                  <Lock className="mx-auto h-10 w-10 text-[#4F6BED]" />
                  <h3 className="font-display text-lg font-bold text-[#11156B]">Day Locked</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Only the current active class day is open. Once you attend and the session is completed, the green tick appears and the next day unlocks automatically.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EDF1FE] pb-3.5">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="navy">{selectedLesson.moduleTitle}</Badge>
                        {selectedLesson.day_number && <Badge tone="blue">Day {selectedLesson.day_number}</Badge>}
                        {selectedLesson.duration_minutes && (
                          <span className="text-xs text-slate-500">{selectedLesson.duration_minutes} mins</span>
                        )}
                      </div>
                      <h3 className="mt-1.5 font-display text-lg font-extrabold text-[#11156B]">
                        {selectedLesson.title}
                      </h3>
                    </div>
                    <Badge tone={selectedLesson.is_completed ? 'green' : 'blue'}>
                      {selectedLesson.is_completed ? 'Completed' : 'Open / Current Day'}
                    </Badge>
                  </div>

                  {selectedLesson.learning_objectives && (
                    <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3.5 text-xs">
                      <p className="font-bold text-[#11156B]">Learning Objectives</p>
                      <p className="mt-1 text-slate-600">{selectedLesson.learning_objectives}</p>
                    </div>
                  )}

                  {(selectedLesson.topics?.length > 0 || selectedLesson.subtopics?.length > 0) && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-[#11156B]">Daily Topics Covered</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(selectedLesson.topics?.length ? selectedLesson.topics : selectedLesson.subtopics).map((topic) => (
                          <span key={topic} className="rounded-lg border border-[#D8E1FB] bg-[#F8FAFF] px-2.5 py-1 text-xs font-medium text-[#11156B]">
                            {topic}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div
                    onContextMenu={(e) => e.preventDefault()}
                    className="select-none rounded-2xl border border-[#D8E1FB] bg-gradient-to-b from-[#F8FAFF] to-white p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#2638A8]">
                      <span>Protected Lesson Content</span>
                      <span>View-Only (No Download)</span>
                    </div>
                    <div className="whitespace-pre-line text-xs text-slate-700 leading-relaxed">
                      {selectedLesson.notes_content || selectedLesson.content || 'Detailed lesson notes will appear here.'}
                    </div>
                  </div>

                  {selectedLesson.has_document && (
                    <Button size="sm" variant="secondary" onClick={() => previewLessonDoc(selectedLesson)}>
                      <Eye className="h-3.5 w-3.5" /> View Protected Lesson Document (View Only)
                    </Button>
                  )}
                </>
              )}
            </Card>
          </div>

          <div className="lg:col-span-4 space-y-4">
            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500">Category Details</span>
                <Badge tone="blue">{catCurriculum?.category?.name || batch.course?.category?.name || batch.course?.title}</Badge>
              </div>
              <div className="space-y-2 rounded-xl bg-[#F6F8FC] p-3.5 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Layers className="h-3.5 w-3.5 text-[#4F6BED]" /> Modules</span>
                  <span className="font-bold text-[#11156B]">{curriculumModules.length}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-[#4F6BED]" /> Total Days</span>
                  <span className="font-bold text-[#11156B]">{catCurriculum?.total_duration_days ?? 0} Days</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><FileText className="h-3.5 w-3.5 text-[#4F6BED]" /> Topics Completed</span>
                  <span className="font-bold text-emerald-700">
                    {allLessons.filter((l) => l.is_completed).length} / {allLessons.length}
                  </span>
                </div>
              </div>
            </Card>

            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#11156B]">Modules & Daily Topics</h3>
                <Badge tone="navy">{allLessons.length} Days</Badge>
              </div>
              <div className="max-h-[30rem] overflow-y-auto space-y-4 pr-1">
                {curriculumModules.map((mod) => (
                  <div key={mod.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#2638A8]">
                        Module {mod.module_number} — {mod.title}
                      </p>
                      {mod.duration_days > 0 && <Badge tone="blue">{mod.duration_days}d</Badge>}
                    </div>
                    <div className="space-y-1.5">
                      {(mod.lessons || []).map((l, lIdx) => {
                        const isActive = Number(selectedLesson?.id) === Number(l.id);
                        return (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => setActiveCurriculumLesson(l)}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                              isActive
                                ? 'border-[#2638A8] bg-[#EEF2FF] font-semibold text-[#11156B]'
                                : 'border-[#EDF1FE] bg-white text-slate-600 hover:bg-[#F8FAFF]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {l.locked ? (
                                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : l.is_completed ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 shrink-0 text-[#4F6BED]" />
                              )}
                              <span className="truncate">
                                Day {l.day_number || lIdx + 1}: {l.title}
                              </span>
                            </span>
                            {l.is_completed ? (
                              <span className="shrink-0 text-[10px] font-bold text-emerald-700">Done</span>
                            ) : l.locked ? (
                              <span className="shrink-0 text-[10px] text-slate-400">Locked</span>
                            ) : (
                              <span className="shrink-0 text-[10px] font-bold text-[#2638A8]">Open</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* 5. CLASS SCHEDULE */}
      {tab === 'schedule' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#11156B] flex items-center gap-2"><Calendar className="h-4 w-4 text-[#2638A8]" /> Class Sessions & Schedule</h3>
            {isAdmin && (
              <Button
                size="sm"
                onClick={() => {
                  setClassForm({
                    lesson_id: allLessons[0]?.id ? String(allLessons[0].id) : '',
                    trainer_id: batch.trainers?.[0]?.id ? String(batch.trainers[0].id) : '',
                    title: '',
                    platform: batch.platform || 'google_meet',
                    meeting_url: '',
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
          <div className="space-y-3">
            {(data.live_classes || []).map((lc) => {
              const access = lc.access_state || {};
              const canJoin = Boolean(access.can_join && lc.meeting_url);
              const meetingStatus = access.meeting_status || lc.meeting_status || lc.status;
              return (
                <div key={lc.id} className="rounded-xl border border-[#E2E7FB] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-sm text-[#11156B]">{lc.title}</p>
                      <Badge status={meetingStatus}>Link: {meetingStatus}</Badge>
                      <Badge status={lc.status}>{lc.status}</Badge>
                      {lc.is_one_day_override && <Badge tone="warning">One-Day Change</Badge>}
                      {lc.is_special_class && <Badge tone="navy">Special Class</Badge>}
                      {lc.topic_completed && <Badge tone="green">Topic Covered</Badge>}
                    </div>
                    <p className="text-slate-600">
                      {formatDate(lc.scheduled_at, true)} ({getActiveTimezone()}{lc.timezone && lc.timezone !== getActiveTimezone() ? ` · Class TZ: ${lc.timezone}` : ''}) · {lc.duration_minutes}m · {lc.platform?.replace('_', ' ').toUpperCase()}
                    </p>
                    {(access.activate_at || lc.activate_at) && (access.deactivate_at || lc.deactivate_at) && (
                      <p className="text-[11px] text-slate-500">
                        Active Window: <strong>{formatDate(access.activate_at || lc.activate_at, true)}</strong> to{' '}
                        <strong>{formatDate(access.deactivate_at || lc.deactivate_at, true)}</strong>
                      </p>
                    )}
                    <p className="text-slate-500">
                      Trainer: <strong>{lc.replacement_trainer ? `${lc.replacement_trainer.name} (Substitute for ${lc.trainer?.name})` : lc.trainer?.name}</strong>
                      {lc.lesson ? ` · Lesson: ${lc.lesson.title}` : ''}
                    </p>
                    {lc.cancellation_reason && <p className="text-rose-700">Note: {lc.cancellation_reason}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!['cancelled', 'holiday', 'completed'].includes(lc.status) && (
                      canJoin ? (
                        <Button size="sm" onClick={() => handleJoinClass(lc)}>
                          <Video className="h-3.5 w-3.5" /> Join Class
                        </Button>
                      ) : (
                        <Badge tone="neutral">
                          {meetingStatus === 'scheduled' ? 'Scheduled (Activates 2h before)' : meetingStatus === 'inactive' ? 'Inactive (Link Closed)' : 'Link Locked'}
                        </Badge>
                      )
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
                    {canTeach && !['cancelled', 'holiday', 'completed'].includes(lc.status) && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => openCompleteWorkflow(lc)}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Complete & Attendance
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSessionStatusModal(lc);
                            setSessionStatusForm({ status: 'holiday', scheduled_at: '', cancellation_reason: '', replacement_scheduled_at: '' });
                          }}
                        >
                          Holiday / Cancel / Reschedule
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {!isStudent && (data.schedule_change_logs || []).length > 0 && (
            <div className="mt-6 pt-4 border-t border-[#EDF1FE] space-y-2.5">
              <h4 className="font-bold text-xs uppercase tracking-wide text-[#11156B]">
                Schedule Change & Chatbot Audit Logs
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                    <tr>
                      <th className="px-3 py-2">Modified At</th>
                      <th className="px-3 py-2">Trainer / Actor</th>
                      <th className="px-3 py-2">Change Type</th>
                      <th className="px-3 py-2">Original Schedule</th>
                      <th className="px-3 py-2">Updated Schedule</th>
                      <th className="px-3 py-2">Link Activation / Deactivation</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Chatbot Message / Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {(data.schedule_change_logs || []).map((log) => (
                      <tr key={log.id}>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-500">{formatDate(log.modified_at, true)}</td>
                        <td className="px-3 py-2 font-semibold text-[#11156B]">{log.trainer?.name || log.changer?.name || 'System'}</td>
                        <td className="px-3 py-2"><Badge tone="blue">{String(log.change_type || '').replace(/_/g, ' ')}</Badge></td>
                        <td className="px-3 py-2">{log.original_scheduled_at ? formatDate(log.original_scheduled_at, true) : '—'}</td>
                        <td className="px-3 py-2">{log.updated_scheduled_at ? formatDate(log.updated_scheduled_at, true) : 'Cancelled'}</td>
                        <td className="px-3 py-2 text-[11px] text-slate-600">
                          {log.activate_at ? `${formatDate(log.activate_at, true)} → ${formatDate(log.deactivate_at, true)}` : '—'}
                        </td>
                        <td className="px-3 py-2"><Badge status={log.new_status}>{log.new_status}</Badge></td>
                        <td className="px-3 py-2 text-slate-600 max-w-xs">{log.chatbot_message || log.cancellation_reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* 5B. CLASS UPDATES */}
      {tab === 'class_updates' && !isStudent && (
        <Card className="p-5 space-y-3">
          <div>
            <h3 className="font-bold text-[#11156B]">Daily Class Completion Updates</h3>
            <p className="text-xs text-slate-500">Trainer-submitted class updates must be confirmed by PCS Super Admin before daily progress advances.</p>
          </div>
          {(data.class_updates || []).length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No class completion updates submitted for this batch yet.</p>
          ) : (
            <div className="space-y-3">
              {(data.class_updates || []).map((u) => (
                <div key={u.id} className="rounded-xl border border-[#E2E7FB] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-[#11156B]">{u.topic_covered || u.live_class?.title || 'Class Session'}</p>
                      <Badge tone={u.review_status === 'confirmed' ? 'green' : 'amber'}>
                        {u.review_status === 'confirmed' ? 'Confirmed by Super Admin' : u.review_status === 'revision_requested' ? 'Revision Requested' : 'Pending Confirmation'}
                      </Badge>
                    </div>
                    <p className="text-slate-600">Trainer: {u.trainer?.name} · Submitted {formatDate(u.submitted_at || u.created_at, true)}</p>
                    {u.session_summary && <p className="text-slate-600">{u.session_summary}</p>}
                  </div>
                  {isAdmin && u.review_status !== 'confirmed' && (
                    <Button size="sm" onClick={() => confirmClassUpdate(u.id)}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Completion
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* 6. ATTENDANCE */}
      {tab === 'attendance' && (
        <Card className="p-5">
          <h3 className="font-bold text-[#11156B] mb-3">Attendance Register</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Session</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Attendance Status</th>
                  <th className="px-4 py-2.5">Join Status</th>
                  <th className="px-4 py-2.5">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {(data.attendance_records || []).map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-semibold text-[#11156B]">{a.student?.name} ({a.student?.user_code})</td>
                    <td className="px-4 py-2.5">{a.live_class?.title}</td>
                    <td className="px-4 py-2.5">{formatDate(a.attendance_date)}</td>
                    <td className="px-4 py-2.5"><Badge status={a.status}>{a.status}</Badge></td>
                    <td className="px-4 py-2.5">{a.join_status?.replace('_', ' ') || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-500">{a.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 7. TASKS */}
      {tab === 'tasks' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#11156B] flex items-center gap-2"><ClipboardCheck className="h-4 w-4 text-[#2638A8]" /> Tasks</h3>
            {canTeach && (
              <Button size="sm" onClick={() => setTaskModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> Assign Batch Task
              </Button>
            )}
          </div>
          <div className="space-y-3">
            {(data.daily_tasks || []).map((t) => (
              <div key={t.id} className="rounded-xl border border-[#E2E7FB] p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#11156B]">{t.title}</p>
                  <span className="text-slate-500">Due: {formatDate(t.due_date)} · Max Marks: {t.max_marks}</span>
                </div>
                <p className="text-slate-600">{t.description}</p>
                {t.submissions?.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-[#EDF1FE] space-y-1">
                    {t.submissions.map((s) => (
                      <div key={s.id} className="flex items-center justify-between bg-[#F8FAFF] px-3 py-1.5 rounded-lg">
                        <span className="font-semibold text-[#11156B]">{s.student?.name} ({s.student?.user_code})</span>
                        <div className="flex items-center gap-2">
                          <Badge status={s.status}>{s.status}</Badge>
                          <span>{s.marks !== null ? `${s.marks}/${t.max_marks}` : 'Pending grade'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 8. NOTES & RESOURCES (NO DOWNLOAD BUTTON) */}
      {tab === 'notes' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-[#11156B] flex items-center gap-2"><FileText className="h-4 w-4 text-[#2638A8]" /> Batch Notes & Resources</h3>
              <p className="text-xs text-slate-500">View-only protected batch study notes and materials.</p>
            </div>
            {canTeach && (
              <Button size="sm" onClick={() => setNoteModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> Share Note
              </Button>
            )}
          </div>
          <div className="space-y-3">
            {(data.batch_notes || []).map((note) => (
              <div key={note.id} className="rounded-xl border border-[#E2E7FB] p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#11156B]">{note.title}</p>
                  <span className="text-slate-400">{note.trainer?.name} · {formatDate(note.created_at)}</span>
                </div>
                {note.content && <p className="text-slate-700 whitespace-pre-wrap select-none">{note.content}</p>}
                <div className="flex flex-wrap gap-2">
                  {note.has_file && (
                    <Button size="sm" variant="outline" onClick={() => previewNoteFile(note)}>
                      <Eye className="h-3.5 w-3.5" /> View Attached Material (View Only)
                    </Button>
                  )}
                  {note.resource_url && (
                    <a href={note.resource_url} target="_blank" rel="noreferrer" className="text-[#2638A8] font-semibold hover:underline">
                      Open Reference Link
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 9. BATCH GROUP CHAT (WHATSAPP-STYLE) */}
      {tab === 'chat' && (
        <Card className="p-4 flex flex-col min-h-[560px]">
          <div className="border-b border-[#EDF1FE] pb-3 mb-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-[#11156B] flex items-center gap-2"><MessageSquare className="h-4 w-4 text-[#2638A8]" /> {batch.name} — Group Chat</h3>
                <p className="text-[11px] text-slate-500">Scoped exclusively to enrolled students and assigned trainers of this batch.</p>
              </div>
              <Badge tone="blue">Batch Only · No Direct DMs</Badge>
            </div>
            {(enrollments || []).length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">Students:</span>
                {(enrollments || []).map((en) => (
                  <span key={en.user_id} className="inline-flex items-center rounded-full bg-[#EEF2FF] text-[#2638A8] px-2 py-0.5 text-[11px] font-semibold">
                    {en.user?.name} ({en.user?.user_code})
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex-1 max-h-[380px] overflow-y-auto space-y-2.5 p-3 rounded-xl bg-[#F4F6FD]">
            {chatMessages.map((msg) => {
              const isMine = !msg.is_bot && Number(msg.user_id) === Number(user?.id);
              return (
                <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs shadow-xs ${isMine ? 'bg-[#2638A8] text-white' : msg.is_bot ? 'bg-[#EEF2FF] text-[#11156B] border border-[#C7D2FE]' : 'bg-white text-[#171A35] border border-[#E2E7FB]'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`font-bold ${isMine ? 'text-blue-100' : 'text-[#11156B]'}`}>
                        {msg.is_bot ? 'PCS Schedule Assistant' : msg.user?.name}
                      </span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded ${isMine ? 'bg-white/20 text-white' : msg.is_bot ? 'bg-[#11156B] text-white' : 'bg-[#EEF2FF] text-[#2638A8]'}`}>
                        {msg.is_bot ? 'Schedule Chatbot' : (msg.user?.role?.display_name || msg.message_type)}
                      </span>
                    </div>
                    {msg.poll ? (
                      <PollMessageCard msg={msg} onVote={handleVoteChatPoll} isDark={isMine} />
                    ) : (
                      <p className="whitespace-pre-wrap">{msg.body}</p>
                    )}
                    {msg.has_attachment && (
                      <div className="mt-2">
                        <Button
                          size="sm"
                          variant={isMine ? 'secondary' : 'outline'}
                          onClick={() => previewChatAttachment(msg)}
                        >
                          <Eye className="h-3.5 w-3.5" /> View {msg.attachment_name || 'Summary Document'} (View Only)
                        </Button>
                      </div>
                    )}
                    <p className={`mt-1 text-[10px] ${isMine ? 'text-blue-200' : 'text-slate-400'}`}>{formatDate(msg.created_at, true)}</p>
                  </div>
                </div>
              );
            })}
          </div>
          {canTeach && showPollComposer ? (
            <div className="mt-3">
              <PollComposer
                onSubmit={handleCreateChatPoll}
                onCancel={() => setShowPollComposer(false)}
                sending={saving}
              />
            </div>
          ) : (
            <form onSubmit={sendChat} className="mt-3 flex flex-wrap gap-2 items-center">
              <select value={chatType} onChange={(e) => setChatType(e.target.value)} className="rounded-xl border border-[#d8dff8] px-2.5 py-2 text-xs bg-white">
                <option value="message">Message</option>
                <option value="doubt">Doubt</option>
                <option value="resource">Resource</option>
                {!isStudent && <option value="announcement">Announcement</option>}
              </select>
              <input
                type="text"
                placeholder="Write a message to this batch group..."
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                className="flex-1 rounded-xl border border-[#d8dff8] px-3.5 py-2 text-xs bg-white"
              />
              {canTeach && (
                <>
                  <input type="file" onChange={(e) => setChatFile(e.target.files?.[0] || null)} className="text-[11px] max-w-[150px]" />
                  <Button type="button" size="sm" variant="secondary" onClick={() => setShowPollComposer(true)}>
                    <BarChart3 className="h-3.5 w-3.5" /> Poll
                  </Button>
                </>
              )}
              <Button type="submit" size="sm"><Send className="h-3.5 w-3.5" /> Send</Button>
            </form>
          )}
        </Card>
      )}

      {/* 10. STUDENT PROGRESS & 11. MARKS */}
      {(tab === 'progress' || tab === 'marks') && (
        <Card className="p-5">
          <h3 className="font-bold text-[#11156B] mb-3">{tab === 'progress' ? 'Individual Student Progress' : 'Student Task Marks'}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Attendance</th>
                  <th className="px-4 py-2.5">Topics Covered</th>
                  <th className="px-4 py-2.5">Tasks Completed</th>
                  <th className="px-4 py-2.5">Avg Task Marks</th>
                  <th className="px-4 py-2.5">Overall Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {(breakdown || []).map((row) => (
                  <tr key={row.student_id}>
                    <td className="px-4 py-2.5">
                      <p className="font-bold text-[#11156B]">{row.name}</p>
                      <p className="text-[11px] text-slate-400">{row.user_code} · {row.company_name}</p>
                    </td>
                    <td className="px-4 py-2.5">{row.attendance_percent}% ({row.classes_attended}P / {row.classes_missed}A / {row.approved_leave_days}L)</td>
                    <td className="px-4 py-2.5">{row.topics_completed} / {row.total_topics}</td>
                    <td className="px-4 py-2.5">{row.tasks_completed} / {row.tasks_assigned}</td>
                    <td className="px-4 py-2.5 font-semibold">{row.average_task_marks ?? '—'}</td>
                    <td className="px-4 py-2.5 w-44"><ProgressBar value={row.progress_percent} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 12. LEAVE REQUESTS */}
      {tab === 'leaves' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#11156B]">Batch Leave Requests</h3>
            {isStudent && <Button size="sm" onClick={() => setLeaveModalOpen(true)}><Plus className="h-3.5 w-3.5" /> Apply for Leave</Button>}
          </div>
          <div className="space-y-2.5">
            {(data.student_leaves || []).map((l) => (
              <div key={l.id} className="rounded-xl border border-[#E2E7FB] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-[#11156B]">{l.student?.name} ({l.student?.user_code})</p>
                  <p className="text-slate-600">{formatDate(l.from_date)} to {formatDate(l.to_date)} · {l.reason}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge status={l.status}>{l.status}</Badge>
                  {canTeach && l.status === 'pending' && (
                    <>
                      <Button size="sm" onClick={() => reviewLeave(l.id, 'approved')}>Approve</Button>
                      <Button size="sm" variant="danger" onClick={() => reviewLeave(l.id, 'rejected')}>Reject</Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 13. TRAINER REPLACEMENT */}
      {tab === 'replacement' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-[#11156B]">Temporary Trainer Replacements</h3>
              <p className="text-xs text-slate-500">Original trainer remains permanently assigned while replacement covers selected dates/sessions.</p>
            </div>
            {isAdmin && <Button size="sm" onClick={openReplacementModal}><Plus className="h-3.5 w-3.5" /> Assign Replacement</Button>}
          </div>
          <div className="space-y-2.5">
            {(data.trainer_replacements || []).map((rep) => (
              <div key={rep.id} className="rounded-xl border border-[#E2E7FB] p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-[#11156B]">
                    Substitute: {rep.replacement_trainer?.name} → Covering: {rep.original_trainer?.name}
                  </p>
                  <p className="text-slate-500">
                    Scope: {rep.live_class ? `Session "${rep.live_class.title}"` : `${formatDate(rep.start_date)} to ${formatDate(rep.end_date)}`} · {rep.reason || 'Schedule coverage'}
                  </p>
                </div>
                <Badge status={rep.status}>{rep.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 14. FEEDBACK */}
      {tab === 'feedback' && (
        <div className="space-y-4">
          {isStudent && (
            <Card className="p-5">
              <h3 className="font-bold text-[#11156B] mb-3 flex items-center gap-2"><Star className="h-4 w-4 text-amber-500" /> Submit Course & Trainer Feedback</h3>
              <form onSubmit={submitFeedback} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Select label="Course Rating (1-5)" value={fbForm.course_rating} onChange={(e) => setFbForm({ ...fbForm, course_rating: e.target.value })} required>
                    {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
                  </Select>
                  <Select label="Trainer Rating (1-5)" value={fbForm.trainer_rating} onChange={(e) => setFbForm({ ...fbForm, trainer_rating: e.target.value })} required>
                    {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
                  </Select>
                  <Select label="Overall Experience (1-5)" value={fbForm.experience_rating} onChange={(e) => setFbForm({ ...fbForm, experience_rating: e.target.value })} required>
                    {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
                  </Select>
                </div>
                <Textarea label="Written Feedback" rows={2} value={fbForm.comments} onChange={(e) => setFbForm({ ...fbForm, comments: e.target.value })} required />
                <Button type="submit" size="sm" loading={saving}>Submit Feedback</Button>
              </form>
            </Card>
          )}
          <Card className="p-5 space-y-2.5">
            <h3 className="font-bold text-[#11156B]">Submitted Course Feedback</h3>
            {(data.feedback || []).map((f) => (
              <div key={f.id} className="rounded-xl border border-[#E2E7FB] p-3 text-xs">
                <p className="font-bold text-[#11156B]">{f.student?.name} — Course {f.course_rating}/5 · Trainer {f.trainer_rating}/5 · Experience {f.experience_rating}/5</p>
                <p className="text-slate-600 mt-1">{f.comments}</p>
              </div>
            ))}
          </Card>
        </div>
      )}

      {/* 15. CERTIFICATES */}
      {tab === 'certificates' && (
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-[#11156B] flex items-center gap-2"><Award className="h-4 w-4 text-[#2638A8]" /> Issued Batch Certificates</h3>
          <div className="space-y-2">
            {(data.certificates || []).map((c) => (
              <div key={c.id} className="rounded-xl border border-[#E2E7FB] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-[#11156B]">{c.certificate_number} — {c.user?.name} ({c.user?.user_code})</p>
                  <p className="text-slate-500">
                    Issued: {formatDate(c.issued_at)}
                    {c.course_start_date && c.course_end_date ? ` · ${formatDate(c.course_start_date)} to ${formatDate(c.course_end_date)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={c.released_to_student ? 'green' : 'amber'}>
                    {c.released_to_student ? 'Released to Student' : (user?.role === 'super_admin' ? 'Pending Organization Share' : 'Pending Vendor Share')}
                  </Badge>
                  {user?.role === 'vendor' && !c.released_to_student && (
                    <Button size="sm" onClick={() => shareCertificate(c.id)}>Share with Student</Button>
                  )}
                  <Link to={`/verify/${c.certificate_number}`}>
                    <Button size="sm" variant="outline">Verify Certificate</Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* MODALS */}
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
                          toast.error(s.conflict_message || 'Already this student is added to another batch at the same time.');
                          return;
                        }
                        setSelectedStudents((p) => (p.includes(val) ? p.filter((x) => x !== val) : [...p, val]));
                      }}
                    />
                    <span className="font-semibold text-[#11156B]">{s.name}</span>
                    <span className="text-slate-500">({s.user_code} · {s.company?.company_name})</span>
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
            <Button variant="outline" onClick={() => setAddStudentsOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Add Selected ({selectedStudents.length})</Button>
          </div>
        </form>
      </Modal>

      <Modal open={assignTrainersOpen} onClose={() => setAssignTrainersOpen(false)} title="Assign Course-Eligible Trainers">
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
                    type="checkbox"
                    checked={selectedTrainers.includes(String(t.id))}
                    onChange={() => {
                      const id = String(t.id);
                      if (t.has_schedule_conflict && !selectedTrainers.includes(id)) {
                        toast.error(t.conflict_message || 'Already this trainer is added to another batch at the same time.');
                        return;
                      }
                      setSelectedTrainers((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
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
            <Button variant="outline" onClick={() => setAssignTrainersOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Trainers</Button>
          </div>
        </form>
      </Modal>

      <Modal open={classModalOpen} onClose={() => setClassModalOpen(false)} title="Schedule Live Class Session" maxWidth="max-w-lg">
        <form onSubmit={handleScheduleClass} className="space-y-3.5">
          <Input label="Session Title" value={classForm.title} onChange={(e) => setClassForm({ ...classForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Topic / Lesson" value={classForm.lesson_id} onChange={(e) => setClassForm({ ...classForm, lesson_id: e.target.value })}>
              <option value="">General Session</option>
              {allLessons.map((l) => <option key={l.id} value={l.id}>{l.day_number ? `Day ${l.day_number}: ` : ''}{l.title}</option>)}
            </Select>
            <Select label="Trainer" value={classForm.trainer_id} onChange={(e) => setClassForm({ ...classForm, trainer_id: e.target.value })}>
              {(batch.trainers || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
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
            <Input label="Duration (Minutes)" type="number" min="15" value={classForm.duration_minutes} onChange={(e) => setClassForm({ ...classForm, duration_minutes: e.target.value })} />
            <Input label="Reminder Lead (Minutes)" type="number" min="5" value={classForm.reminder_minutes_before} onChange={(e) => setClassForm({ ...classForm, reminder_minutes_before: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setClassModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Schedule Session</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(sessionStatusModal)} onClose={() => setSessionStatusModal(null)} title="Update Class Status (Holiday / Cancel / Reschedule)">
        <form onSubmit={handleSessionStatusUpdate} className="space-y-3.5">
          <Select label="Action / Status" value={sessionStatusForm.status} onChange={(e) => setSessionStatusForm({ ...sessionStatusForm, status: e.target.value })} required>
            <option value="holiday">Mark as Holiday</option>
            <option value="cancelled">Cancel Session</option>
            <option value="rescheduled">Reschedule Session</option>
          </Select>
          {sessionStatusForm.status === 'rescheduled' && (
            <Input label="New Date & Time" type="datetime-local" value={sessionStatusForm.scheduled_at} onChange={(e) => setSessionStatusForm({ ...sessionStatusForm, scheduled_at: e.target.value })} required />
          )}
          {['holiday', 'cancelled'].includes(sessionStatusForm.status) && (
            <Input label="Optional Replacement Makeup Session Date & Time" type="datetime-local" value={sessionStatusForm.replacement_scheduled_at} onChange={(e) => setSessionStatusForm({ ...sessionStatusForm, replacement_scheduled_at: e.target.value })} />
          )}
          <Textarea label="Reason / Notification Note" rows={2} value={sessionStatusForm.cancellation_reason} onChange={(e) => setSessionStatusForm({ ...sessionStatusForm, cancellation_reason: e.target.value })} required />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSessionStatusModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save & Notify Students</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(completeModal)} onClose={() => setCompleteModal(null)} title="Complete Daily Class Workflow" subtitle={completeModal?.title} maxWidth="max-w-2xl">
        <form onSubmit={handleCompleteSession} className="space-y-3.5">
          <div className="max-h-48 overflow-y-auto rounded-xl border border-[#E2E7FB] p-3 space-y-2 text-xs">
            <p className="font-bold text-[#11156B]">1. Mark Student Attendance</p>
            {completeRecords.map((rec, idx) => (
              <div key={rec.student_id} className="flex items-center justify-between gap-2">
                <span>{rec.name} ({rec.user_code})</span>
                <select
                  value={rec.status}
                  onChange={(e) => setCompleteRecords((p) => p.map((r, i) => (i === idx ? { ...r, status: e.target.value } : r)))}
                  className="rounded-lg border border-[#d8dff8] px-2 py-1"
                >
                  <option value="present">Present</option>
                  <option value="absent">Absent</option>
                  <option value="approved_leave">Approved Leave</option>
                  <option value="late">Late</option>
                </select>
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={completeForm.mark_topic_completed} onChange={(e) => setCompleteForm({ ...completeForm, mark_topic_completed: e.target.checked })} />
            <span>2. Mark planned Topic/Lesson as completed & update progress</span>
          </label>
          <Textarea label="3. Session Notes / Summary" rows={2} value={completeForm.session_notes} onChange={(e) => setCompleteForm({ ...completeForm, session_notes: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Share Batch Note Title (Optional)" value={completeForm.note_title} onChange={(e) => setCompleteForm({ ...completeForm, note_title: e.target.value })} />
            <Input label="Assign Post-Class Task Title (Optional)" value={completeForm.task_title} onChange={(e) => setCompleteForm({ ...completeForm, task_title: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCompleteModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Complete Session</Button>
          </div>
        </form>
      </Modal>

      <Modal open={taskModalOpen} onClose={() => setTaskModalOpen(false)} title="Assign Task to Batch or Selected Students" maxWidth="max-w-xl">
        <form onSubmit={handleCreateTask} className="space-y-3.5">
          <Input label="Task Title" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} required />
          <Textarea label="Description" rows={2} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Due Date" type="datetime-local" value={taskForm.due_date} onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} />
            <Input label="Max Marks" type="number" min="1" value={taskForm.max_marks} onChange={(e) => setTaskForm({ ...taskForm, max_marks: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1">Assign to Selected Students (Leave unchecked for whole batch)</label>
            <div className="max-h-28 overflow-y-auto rounded-xl border border-[#d8dff8] p-2 space-y-1 text-xs">
              {(enrollments || []).map((en) => (
                <label key={en.user_id} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taskForm.assigned_student_ids.includes(String(en.user_id))}
                    onChange={() => {
                      const val = String(en.user_id);
                      setTaskForm((p) => ({
                        ...p,
                        assigned_student_ids: p.assigned_student_ids.includes(val)
                          ? p.assigned_student_ids.filter((x) => x !== val)
                          : [...p.assigned_student_ids, val],
                      }));
                    }}
                  />
                  <span>{en.user?.name} ({en.user?.user_code})</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTaskModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Assign Task</Button>
          </div>
        </form>
      </Modal>

      <Modal open={noteModalOpen} onClose={() => setNoteModalOpen(false)} title="Share Protected Batch Note">
        <form onSubmit={handleShareNote} className="space-y-3.5">
          <Input label="Note Title" value={noteForm.title} onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })} required />
          <Textarea label="Content" rows={3} value={noteForm.content} onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })} />
          <Input label="Reference Link (Optional)" value={noteForm.resource_url} onChange={(e) => setNoteForm({ ...noteForm, resource_url: e.target.value })} />
          <input type="file" accept=".pdf,.txt,.md,.png,.jpg,.jpeg,.doc,.docx,.ppt,.pptx" onChange={(e) => setNoteForm({ ...noteForm, file: e.target.files?.[0] || null })} className="text-xs" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNoteModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Share Note</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(noteViewer)} onClose={() => { if (noteViewer?.url) URL.revokeObjectURL(noteViewer.url); setNoteViewer(null); }} title={noteViewer?.title || 'Protected Note'} subtitle="View-only preview (downloads disabled)" maxWidth="max-w-4xl">
        {noteViewer && (
          <div onContextMenu={(e) => e.preventDefault()} className="select-none space-y-3">
            {noteViewer.textContent ? (
              <pre className="whitespace-pre-wrap rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 text-xs text-slate-700 leading-relaxed max-h-[70vh] overflow-y-auto font-sans">
                {noteViewer.textContent}
              </pre>
            ) : noteViewer.mime?.startsWith('image/') ? (
              <img src={noteViewer.url} alt={noteViewer.title} className="max-h-[70vh] mx-auto rounded-xl" />
            ) : (
              <iframe title={noteViewer.title} src={`${noteViewer.url}#toolbar=0&navpanes=0`} className="w-full h-[70vh] rounded-xl border border-[#E2E7FB]" />
            )}
          </div>
        )}
      </Modal>

      <Modal open={leaveModalOpen} onClose={() => setLeaveModalOpen(false)} title="Apply for Leave">
        <form onSubmit={submitStudentLeave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Input label="From Date" type="date" value={leaveForm.from_date} onChange={(e) => setLeaveForm({ ...leaveForm, from_date: e.target.value })} required />
            <Input label="To Date" type="date" value={leaveForm.to_date} onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })} required />
          </div>
          <Textarea label="Reason" rows={3} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} required />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setLeaveModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit to Trainer</Button>
          </div>
        </form>
      </Modal>

      <Modal open={replaceModalOpen} onClose={() => setReplaceModalOpen(false)} title="Assign Temporary Replacement Trainer" maxWidth="max-w-lg">
        <form onSubmit={submitReplacement} className="space-y-3.5">
          <Select label="Original Trainer" value={replaceForm.original_trainer_id} onChange={(e) => setReplaceForm({ ...replaceForm, original_trainer_id: e.target.value })} required>
            {(batch.trainers || []).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.user_code})</option>)}
          </Select>
          <Select label="Qualified Replacement Trainer" value={replaceForm.replacement_trainer_id} onChange={(e) => setReplaceForm({ ...replaceForm, replacement_trainer_id: e.target.value })} required>
            <option value="">Choose eligible replacement trainer...</option>
            {eligibleTrainers.filter((t) => String(t.id) !== String(replaceForm.original_trainer_id)).map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.user_code})</option>
            ))}
          </Select>
          <Select label="Specific Session (Optional — leave empty to use Date Range)" value={replaceForm.live_class_id} onChange={(e) => setReplaceForm({ ...replaceForm, live_class_id: e.target.value })}>
            <option value="">Apply to Date Range below</option>
            {(data.live_classes || []).map((lc) => <option key={lc.id} value={lc.id}>{lc.title} ({formatDate(lc.scheduled_at, true)})</option>)}
          </Select>
          {!replaceForm.live_class_id && (
            <div className="grid grid-cols-2 gap-3">
              <Input label="From Date" type="date" value={replaceForm.start_date} onChange={(e) => setReplaceForm({ ...replaceForm, start_date: e.target.value })} required />
              <Input label="To Date" type="date" value={replaceForm.end_date} onChange={(e) => setReplaceForm({ ...replaceForm, end_date: e.target.value })} required />
            </div>
          )}
          <Textarea label="Reason" rows={2} value={replaceForm.reason} onChange={(e) => setReplaceForm({ ...replaceForm, reason: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReplaceModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Assign Temporary Replacement</Button>
          </div>
        </form>
      </Modal>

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
          <Textarea label="Reason / Notes" rows={2} value={adminOverrideForm.reason} onChange={(e) => setAdminOverrideForm({ ...adminOverrideForm, reason: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAdminOverrideModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Apply Override</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
