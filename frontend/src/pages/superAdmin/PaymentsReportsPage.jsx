import { useCallback, useEffect, useState } from 'react';
import { Award, BarChart3, Download, GraduationCap, Layers } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function PaymentsReportsPage() {
  const [tab, setTab] = useState('companies');
  const [reports, setReports] = useState(null);
  const [feedbackData, setFeedbackData] = useState({ feedback: [], averages: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.get('/super-admin/reports'),
      api.get('/course-feedback'),
    ])
      .then(([rRes, fbRes]) => {
        setReports(rRes.data);
        setFeedbackData(fbRes.data || { feedback: [], averages: {} });
      })
      .catch((err) => {
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const exportCsv = async () => {
    try {
      const res = await api.get('/super-admin/reports/export', { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pcs-learnsphere-platform-report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export report.'));
    }
  };

  if (loading) return <PageLoader />;
  if (error || !reports) return <ErrorState message={error} onRetry={loadData} />;

  const tabs = [
    { key: 'companies', label: 'Organizations & Institutions' },
    { key: 'enrollments', label: `Batch Seats (${reports.enrollment_report?.length || 0})` },
    { key: 'batches', label: `Batches (${reports.batch_report?.length || 0})` },
    { key: 'attendance_tasks', label: 'Attendance & Tasks' },
    { key: 'leaves_replacements', label: 'Leaves & Replacements' },
    { key: 'certificates_feedback', label: 'Certificates & Feedback' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Reports & Analytics' }]}
        title="Platform Learning Analytics & Reports"
        subtitle="Company, institution/internship, batch, attendance, task marks, leave, trainer replacement, certificate, email, and feedback reports."
        actions={
          <Button variant="outline" onClick={exportCsv}>
            <Download className="h-4 w-4" />
            Export CSV Report
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Active Batches" value={reports.active_batches || 0} subtitle={`${reports.trainer_sharing_count || 0} trainer allocations`} icon={Layers} />
        <StatCard title="Certificates Issued" value={reports.certificates_issued || 0} subtitle="QR-verified valid credentials" icon={Award} />
        <StatCard title="Tasks Completed & Avg Marks" value={`${reports.task_stats?.completed || 0}`} subtitle={`Average Marks: ${reports.task_stats?.avg_marks ?? 0}`} icon={BarChart3} />
      </div>

      <Tabs items={tabs} activeKey={tab} onChange={setTab} />

      {tab === 'companies' && (
        <div className="space-y-6">
          <Card className="p-6">
            <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Organization Activity Summary</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F6F8FC] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Organization</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Trainers</th>
                    <th className="px-4 py-3">Students</th>
                    <th className="px-4 py-3">Batches</th>
                    <th className="px-4 py-3">Batch Seats</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1FE]">
                  {(reports.company_breakdown || []).map((c) => (
                    <tr key={c.id} className="hover:bg-[#F8FAFF]">
                      <td className="px-4 py-3 font-bold text-[#11156B]">{c.company_name}</td>
                      <td className="px-4 py-3 capitalize">{c.company_type}</td>
                      <td className="px-4 py-3">{c.trainers_count}</td>
                      <td className="px-4 py-3">{c.students_count}</td>
                      <td className="px-4 py-3">{c.batches_count}</td>
                      <td className="px-4 py-3">{c.enrollments_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-6">
            <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Institutions & Internship Groups</h2>
            {(reports.institutions_breakdown || []).length === 0 ? (
              <p className="text-xs text-slate-500">No institution or internship groups created yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F6F8FC] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Institution / Program</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Students</th>
                      <th className="px-4 py-3">Batches</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {(reports.institutions_breakdown || []).map((inst) => (
                      <tr key={inst.id}>
                        <td className="px-4 py-3 font-mono text-[#2638A8]">{inst.institution_code}</td>
                        <td className="px-4 py-3 font-bold text-[#11156B]">{inst.name}</td>
                        <td className="px-4 py-3 capitalize">{inst.institution_type}</td>
                        <td className="px-4 py-3">{inst.students_count}</td>
                        <td className="px-4 py-3">{inst.batches_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'enrollments' && (
        <Card className="p-6">
          <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Student Batch Allocation Report</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Organization / Ownership</th>
                  <th className="px-4 py-2.5">Course</th>
                  <th className="px-4 py-2.5">Batch</th>
                  <th className="px-4 py-2.5">Progress</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {(reports.enrollment_report || []).map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 font-semibold text-[#11156B]">{e.user?.name} ({e.user?.user_code})</td>
                    <td className="px-4 py-2.5">{e.company?.company_name}</td>
                    <td className="px-4 py-2.5">{e.course?.title}</td>
                    <td className="px-4 py-2.5">{e.batch?.name || 'Unassigned'}</td>
                    <td className="px-4 py-2.5">{e.progress_percent}%</td>
                    <td className="px-4 py-2.5"><Badge status={e.status}>{e.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'batches' && (
        <Card className="p-6">
          <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Batch & Trainer Allocation Report</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Batch</th>
                  <th className="px-4 py-2.5">Course</th>
                  <th className="px-4 py-2.5">Trainers</th>
                  <th className="px-4 py-2.5">Students / Sessions</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {(reports.batch_report || []).map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-semibold text-[#11156B]">{b.name} ({b.batch_code})</td>
                    <td className="px-4 py-2.5">{b.course?.title}</td>
                    <td className="px-4 py-2.5">{b.trainers?.map((t) => t.name).join(', ') || 'Unassigned'}</td>
                    <td className="px-4 py-2.5">{b.enrollments_count} students · {b.live_classes_count} sessions</td>
                    <td className="px-4 py-2.5"><Badge status={b.status}>{b.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'attendance_tasks' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#11156B]">Attendance & Email Delivery Summary</h3>
            <p>Present: <strong>{reports.attendance_breakdown?.present || 0}</strong> · Late: <strong>{reports.attendance_breakdown?.late || 0}</strong> · Absent: <strong>{reports.attendance_breakdown?.absent || 0}</strong> · On Leave: <strong>{reports.attendance_breakdown?.on_leave || 0}</strong></p>
            <p>Emails Sent: <strong>{reports.email_delivery_stats?.sent || 0}</strong> · Failed: <strong>{reports.email_delivery_stats?.failed || 0}</strong> · Logged Only: <strong>{reports.email_delivery_stats?.logged_only || 0}</strong></p>
          </Card>
          <Card className="p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#11156B]">Task Completion & Marks Summary</h3>
            <p>Total Daily Tasks: <strong>{reports.task_stats?.total_tasks || 0}</strong></p>
            <p>Pending Grading: <strong>{reports.task_stats?.submitted || 0}</strong> · Completed/Reviewed: <strong>{reports.task_stats?.completed || 0}</strong> · Average Marks: <strong>{reports.task_stats?.avg_marks ?? 0}</strong></p>
          </Card>
        </div>
      )}

      {tab === 'leaves_replacements' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#11156B]">Recent Leave Requests</h3>
            {(reports.leave_report?.student_leaves || []).map((l) => (
              <div key={`sl-${l.id}`} className="flex justify-between py-1.5 border-b border-[#EDF1FE]">
                <span>Student: {l.student?.name} ({l.batch?.name}) · {formatDate(l.from_date)}</span>
                <Badge status={l.status}>{l.status}</Badge>
              </div>
            ))}
            {(reports.leave_report?.trainer_leaves || []).map((l) => (
              <div key={`tl-${l.id}`} className="flex justify-between py-1.5 border-b border-[#EDF1FE]">
                <span>Trainer: {l.trainer?.name} · {formatDate(l.from_date)}</span>
                <Badge status={l.status}>{l.status}</Badge>
              </div>
            ))}
          </Card>
          <Card className="p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#11156B]">Trainer Replacement Report</h3>
            {(reports.replacement_report || []).map((r) => (
              <div key={r.id} className="flex justify-between py-1.5 border-b border-[#EDF1FE]">
                <span>{r.batch?.name}: {r.replacement_trainer?.name} covering {r.original_trainer?.name}</span>
                <Badge status={r.status}>{r.status}</Badge>
              </div>
            ))}
          </Card>
        </div>
      )}

      {tab === 'certificates_feedback' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#11156B]">Issued Certificates</h3>
            {(reports.certificates_report || []).map((c) => (
              <div key={c.id} className="flex justify-between py-1.5 border-b border-[#EDF1FE]">
                <span>{c.certificate_number} — {c.user?.name} ({c.course?.title})</span>
                <Badge status={c.status}>{c.status}</Badge>
              </div>
            ))}
          </Card>
          <Card className="p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#11156B]">
              Student Course Feedback (Avg: Course {feedbackData.averages?.course_rating || 0}/5 · Trainer {feedbackData.averages?.trainer_rating || 0}/5)
            </h3>
            {(feedbackData.feedback || []).map((f) => (
              <div key={f.id} className="py-1.5 border-b border-[#EDF1FE]">
                <p className="font-semibold text-[#11156B]">{f.student?.name} · {f.course?.title} ({f.course_rating}/5)</p>
                <p className="text-slate-600">{f.comments}</p>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}
