import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, BarChart3, Layers } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { DownloadFormatButton } from '../../components/ui/DownloadFormatButton';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { downloadTableAsExcel, downloadTableAsPdf, parseCsvToTable } from '../../utils/exportData';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function PaymentsReportsPage() {
  const [tab, setTab] = useState('companies');
  const [reports, setReports] = useState(null);
  const [feedbackData, setFeedbackData] = useState({ feedback: [], averages: {} });
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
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

  const handleDownloadReport = async (format) => {
    try {
      const res = await api.get('/super-admin/reports/export', { responseType: 'text' });
      const { headers, rows } = parseCsvToTable(res.data);
      if (headers.length === 0) {
        toast.error('No report data available to download.');
        return;
      }

      const filename = 'pcs-learnsphere-platform-report';
      if (format === 'pdf') {
        downloadTableAsPdf({
          title: 'PCS LearnSphere Platform Report',
          subtitle: 'Organizations, institutions, students, trainers, batches, and enrollments',
          headers,
          rows,
          filename,
        });
        toast.success('Downloaded platform report as PDF.');
        return;
      }

      downloadTableAsExcel({
        headers,
        rows,
        sheetName: 'Platform Report',
        filename,
      });
      toast.success('Downloaded platform report as Excel.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export report.'));
    }
  };

  const companyOptions = useMemo(
    () => extractUniqueOptions(reports?.company_breakdown || [], (c) => c.company_name),
    [reports]
  );

  const filteredCompanies = useMemo(
    () =>
      (reports?.company_breakdown || []).filter((c) => {
        if (companyFilter && c.company_name !== companyFilter) return false;
        return matchesSearch([c.company_name, c.company_type], search);
      }),
    [reports, companyFilter, search]
  );

  const filteredInstitutions = useMemo(
    () =>
      (reports?.institutions_breakdown || []).filter((inst) =>
        matchesSearch([inst.institution_code, inst.name, inst.institution_type], search)
      ),
    [reports, search]
  );

  const filteredEnrollments = useMemo(
    () =>
      (reports?.enrollment_report || []).filter((e) => {
        if (companyFilter && e.company?.company_name !== companyFilter) return false;
        if (statusFilter && e.status !== statusFilter) return false;
        return matchesSearch(
          [e.user?.name, e.user?.user_code, e.company?.company_name, e.course?.title, e.batch?.name, e.status],
          search
        );
      }),
    [reports, companyFilter, statusFilter, search]
  );

  const filteredBatches = useMemo(
    () =>
      (reports?.batch_report || []).filter((b) => {
        if (statusFilter && b.status !== statusFilter) return false;
        return matchesSearch(
          [b.name, b.batch_code, b.course?.title, ...(b.trainers || []).map((t) => t.name), b.status],
          search
        );
      }),
    [reports, statusFilter, search]
  );

  const filteredStudentLeaves = useMemo(
    () =>
      (reports?.leave_report?.student_leaves || []).filter((l) => {
        if (statusFilter && l.status !== statusFilter) return false;
        return matchesSearch([l.student?.name, l.batch?.name, l.status], search);
      }),
    [reports, statusFilter, search]
  );

  const filteredTrainerLeaves = useMemo(
    () =>
      (reports?.leave_report?.trainer_leaves || []).filter((l) => {
        if (statusFilter && l.status !== statusFilter) return false;
        return matchesSearch([l.trainer?.name, l.status], search);
      }),
    [reports, statusFilter, search]
  );

  const filteredReplacements = useMemo(
    () =>
      (reports?.replacement_report || []).filter((r) => {
        if (statusFilter && r.status !== statusFilter) return false;
        return matchesSearch(
          [r.batch?.name, r.replacement_trainer?.name, r.original_trainer?.name, r.status],
          search
        );
      }),
    [reports, statusFilter, search]
  );

  const filteredCertificates = useMemo(
    () =>
      (reports?.certificates_report || []).filter((c) => {
        if (statusFilter && c.status !== statusFilter) return false;
        return matchesSearch([c.certificate_number, c.user?.name, c.course?.title, c.status], search);
      }),
    [reports, statusFilter, search]
  );

  const filteredFeedback = useMemo(
    () =>
      (feedbackData.feedback || []).filter((f) =>
        matchesSearch([f.student?.name, f.course?.title, f.comments], search)
      ),
    [feedbackData, search]
  );

  if (loading) return <PageLoader />;
  if (error || !reports) return <ErrorState message={error} onRetry={loadData} />;

  const tabs = [
    { key: 'companies', label: 'Organizations & Institutions' },
    { key: 'enrollments', label: `Batch Seats (${filteredEnrollments.length})` },
    { key: 'batches', label: `Batches (${filteredBatches.length})` },
    { key: 'attendance_tasks', label: 'Attendance & Tasks' },
    { key: 'leaves_replacements', label: 'Leaves & Replacements' },
    { key: 'certificates_feedback', label: 'Certificates & Feedback' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Reports' }]}
        title="Platform Learning Analytics & Reports"
        subtitle="Company, institution/internship, batch, attendance, task marks, leave, trainer replacement, certificate, email, and feedback reports."
        actions={
          <DownloadFormatButton
            onSelectExcel={() => handleDownloadReport('excel')}
            onSelectPdf={() => handleDownloadReport('pdf')}
          />
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Active Batches" value={reports.active_batches || 0} subtitle={`${reports.trainer_sharing_count || 0} trainer allocations`} icon={Layers} />
        <StatCard title="Certificates Issued" value={reports.certificates_issued || 0} subtitle="QR-verified valid credentials" icon={Award} />
        <StatCard title="Tasks Completed & Avg Marks" value={`${reports.task_stats?.completed || 0}`} subtitle={`Average Marks: ${reports.task_stats?.avg_marks ?? 0}`} icon={BarChart3} />
      </div>

      <Tabs items={tabs} activeKey={tab} onChange={setTab} />

      {tab !== 'attendance_tasks' && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Filter report rows by student, organization, batch, course, or certificate..."
          selects={[
            ...(['companies', 'enrollments'].includes(tab)
              ? [{
                  key: 'company',
                  value: companyFilter,
                  onChange: setCompanyFilter,
                  allLabel: 'All Organizations',
                  options: companyOptions,
                }]
              : []),
            ...(tab !== 'companies'
              ? [{
                  key: 'status',
                  value: statusFilter,
                  onChange: setStatusFilter,
                  allLabel: 'All Statuses',
                  options: [
                    { value: 'active', label: 'Active' },
                    { value: 'completed', label: 'Completed' },
                    { value: 'pending', label: 'Pending' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'rejected', label: 'Rejected' },
                    { value: 'valid', label: 'Valid' },
                    { value: 'revoked', label: 'Revoked' },
                  ],
                }]
              : []),
          ]}
          onClear={() => {
            setSearch('');
            setCompanyFilter('');
            setStatusFilter('');
          }}
        />
      )}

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
                  {filteredCompanies.map((c) => (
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
            {filteredInstitutions.length === 0 ? (
              <p className="text-xs text-slate-500">No matching institution or internship groups.</p>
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
                    {filteredInstitutions.map((inst) => (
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
                {filteredEnrollments.map((e) => (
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
                {filteredBatches.map((b) => (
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
            {filteredStudentLeaves.map((l) => (
              <div key={`sl-${l.id}`} className="flex justify-between py-1.5 border-b border-[#EDF1FE]">
                <span>Student: {l.student?.name} ({l.batch?.name}) · {formatDate(l.from_date)}</span>
                <Badge status={l.status}>{l.status}</Badge>
              </div>
            ))}
            {filteredTrainerLeaves.map((l) => (
              <div key={`tl-${l.id}`} className="flex justify-between py-1.5 border-b border-[#EDF1FE]">
                <span>Trainer: {l.trainer?.name} · {formatDate(l.from_date)}</span>
                <Badge status={l.status}>{l.status}</Badge>
              </div>
            ))}
          </Card>
          <Card className="p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#11156B]">Trainer Replacement Report</h3>
            {filteredReplacements.map((r) => (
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
            {filteredCertificates.map((c) => (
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
            {filteredFeedback.map((f) => (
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
