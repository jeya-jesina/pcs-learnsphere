import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Award, Calendar, ClipboardCheck, GraduationCap, Layers } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentDetailsPage() {
  const { userId } = useParams();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';

  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error || 'Student not found'} onRetry={loadDetails} />;

  const student = data.user;
  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'enrollments', label: `Enrollments (${data.enrollments?.length || 0})` },
    { key: 'batches', label: `Batches (${data.batches?.length || 0})` },
    { key: 'schedule', label: `Schedule (${data.schedule?.length || 0})` },
    { key: 'attendance', label: `Attendance (${data.attendance?.length || 0})` },
    { key: 'tasks', label: `Tasks (${data.tasks?.length || 0})` },
    { key: 'progress', label: 'Progress' },
    { key: 'certificates', label: `Certificates (${data.certificates?.length || 0})` },
    { key: 'leaves', label: `Leave (${data.leaves?.length || 0})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Students', to: `${basePath}/students` },
          { label: student.name },
        ]}
        title={student.name}
        subtitle={`Student ID: ${student.user_code}${student.email ? ` · ${student.email}` : ''} · ${student.company?.company_name || ''}`}
        actions={
          <div className="flex gap-2">
            <Link to={`${basePath}/students`}><Button variant="outline"><ArrowLeft className="h-4 w-4" /> Back to List</Button></Link>
            <Link to={`${basePath}/students/${student.id}/edit`}><Button variant="secondary">Edit Student</Button></Link>
          </div>
        }
      />

      <Tabs items={tabs} activeKey={tab} onChange={setTab} />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Card className="p-5 md:col-span-2 space-y-3 text-xs">
            <p className="font-bold text-sm text-[#11156B] flex items-center gap-2"><GraduationCap className="h-5 w-5 text-[#2638A8]" /> Student Profile</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><span className="text-slate-500">Student Name:</span> <span className="font-semibold text-[#11156B]">{student.name}</span></div>
              <div><span className="text-slate-500">Student ID:</span> <span className="font-mono font-bold text-[#11156B]">{student.user_code}</span></div>
              <div><span className="text-slate-500">College Name:</span> <span className="font-semibold">{student.college_name || '—'}</span></div>
              <div><span className="text-slate-500">Degree:</span> <span className="font-semibold">{student.degree || '—'}</span></div>
              <div><span className="text-slate-500">Course Details:</span> <span className="font-semibold text-[#11156B]">{student.course?.title || '—'}</span></div>
              <div><span className="text-slate-500">Email Address:</span> <span className="font-semibold">{student.email || 'Protected (Organization Private)'}</span></div>
              <div><span className="text-slate-500">Phone Number:</span> <span className="font-semibold">{student.phone || 'Protected (Organization Private)'}</span></div>
              <div>
                <span className="text-slate-500">Purpose of Joining:</span>{' '}
                {student.purpose_of_joining ? (
                  <Badge tone={student.purpose_of_joining === 'Internship' ? 'blue' : student.purpose_of_joining === 'Course' ? 'green' : 'navy'}>{student.purpose_of_joining}</Badge>
                ) : (
                  <span className="font-semibold">—</span>
                )}
              </div>
              <div><span className="text-slate-500">Status:</span> <Badge status={student.status}>{student.status}</Badge></div>
              <div><span className="text-slate-500">Organization:</span> <span className="font-semibold">{student.company?.company_name}</span></div>
              {(student.institution?.company_name || student.institution?.college_name || student.institution?.name) && (
                <div>
                  <span className="text-slate-500">
                    {student.institution?.institution_type === 'college_management' ? 'College Management:' : 'Institution:'}
                  </span>{' '}
                  <span className="font-semibold">
                    {student.institution.company_name || student.institution.college_name || student.institution.name}
                  </span>
                </div>
              )}
            </div>
          </Card>
          <Card className="p-5 space-y-2 text-xs">
            <p className="font-bold text-[#11156B]">Summary</p>
            <p>Enrollments: <strong>{data.enrollments?.length || 0}</strong></p>
            <p>Active Batches: <strong>{data.batches?.length || 0}</strong></p>
            <p>Completed Tasks: <strong>{(data.tasks || []).filter((t) => ['completed', 'graded', 'reviewed'].includes(t.status)).length}</strong></p>
            <p>Certificates: <strong>{data.certificates?.length || 0}</strong></p>
          </Card>
        </div>
      )}

      {(tab === 'enrollments' || tab === 'progress') && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Course</th>
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Enrolled Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.enrollments || []).map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-bold text-[#11156B]">{e.course?.title}</td>
                  <td className="px-4 py-3">{e.batch?.name || 'Pending Allocation'}</td>
                  <td className="px-4 py-3 w-48"><ProgressBar value={e.progress_percent} /></td>
                  <td className="px-4 py-3"><Badge status={e.status}>{e.status}</Badge></td>
                  <td className="px-4 py-3 text-slate-500">{formatDate(e.enrolled_at || e.requested_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'batches' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(data.batches || []).map((b) => (
            <Card key={b.id} className="p-4">
              <Link to={`${basePath}/batches/${b.id}`} className="font-bold text-[#11156B] hover:underline flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#2638A8]" /> {b.name} ({b.batch_code})
              </Link>
              <p className="text-xs text-slate-500 mt-1">{b.course?.title} · Trainers: {(b.trainers || []).map((t) => t.name).join(', ') || 'TBA'}</p>
            </Card>
          ))}
        </div>
      )}

      {tab === 'schedule' && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Trainer</th>
                <th className="px-4 py-3">Scheduled Time</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.schedule || []).map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-semibold text-[#11156B]">{s.title}</td>
                  <td className="px-4 py-3">{s.batch?.name || '—'}</td>
                  <td className="px-4 py-3">{s.trainer?.name || '—'}</td>
                  <td className="px-4 py-3 flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-[#2638A8]" /> {formatDate(s.scheduled_at, true)}</td>
                  <td className="px-4 py-3"><Badge status={s.status}>{s.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'attendance' && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Session</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.attendance || []).map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 font-semibold text-[#11156B]">{a.live_class?.title || 'Class'}</td>
                  <td className="px-4 py-3">{formatDate(a.attendance_date)}</td>
                  <td className="px-4 py-3"><Badge status={a.status}>{a.status}</Badge></td>
                  <td className="px-4 py-3 text-slate-500">{a.remarks || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'tasks' && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Task</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Marks</th>
                <th className="px-4 py-3">Submitted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.tasks || []).map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3 font-semibold text-[#11156B] flex items-center gap-1.5"><ClipboardCheck className="h-3.5 w-3.5 text-[#2638A8]" /> {t.task?.title}</td>
                  <td className="px-4 py-3"><Badge status={t.status}>{t.status}</Badge></td>
                  <td className="px-4 py-3">{t.marks ?? '—'} / {t.task?.max_marks ?? 100}</td>
                  <td className="px-4 py-3">{formatDate(t.submitted_at, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'certificates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(data.certificates || []).map((c) => (
            <Card key={c.id} className="p-4 flex items-center justify-between">
              <div>
                <p className="font-bold text-[#11156B] flex items-center gap-1.5"><Award className="h-4 w-4 text-[#2638A8]" /> {c.certificate_number}</p>
                <p className="text-xs text-slate-500 mt-1">{c.course?.title} · Issued {formatDate(c.issued_at)}</p>
              </div>
              <Badge status={c.status}>{c.status}</Badge>
            </Card>
          ))}
        </div>
      )}

      {tab === 'leaves' && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.leaves || []).map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3 font-semibold">{l.batch?.name}</td>
                  <td className="px-4 py-3">{formatDate(l.from_date)} - {formatDate(l.to_date)}</td>
                  <td className="px-4 py-3">{l.reason}</td>
                  <td className="px-4 py-3"><Badge status={l.status}>{l.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
