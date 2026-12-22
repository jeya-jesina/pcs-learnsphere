import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Building2,
  CalendarOff,
  CheckSquare,
  ClipboardCheck,
  GraduationCap,
  Layers,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { AttendanceReportSection } from '../../components/reports/AttendanceReportSection';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { DownloadFormatButton } from '../../components/ui/DownloadFormatButton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { downloadTableAsExcel, downloadTableAsPdf, parseCsvToTable } from '../../utils/exportData';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

const REPORT_EXPORT_META = {
  companies: {
    filename: 'pcs-learnsphere-organizations-report',
    title: 'Organizations & Institutions Report',
    subtitle: 'Organization activity, students, trainers, batches, and enrollments',
    sheetName: 'Organizations',
  },
  enrollments: {
    filename: 'pcs-learnsphere-batch-seats-report',
    title: 'Batch Seats & Student Allocation Report',
    subtitle: 'Student batch enrollments, progress percentages, and statuses',
    sheetName: 'Batch Seats',
  },
  batches: {
    filename: 'pcs-learnsphere-batches-report',
    title: 'Batches & Trainer Allocation Report',
    subtitle: 'Active and completed batches, trainers, students, and session counts',
    sheetName: 'Batches',
  },
  attendance_tasks: {
    filename: 'pcs-learnsphere-attendance-report',
    title: 'Detailed Student-wise Attendance Report',
    subtitle: 'Individual recorded attendance entries matching applied filters',
    sheetName: 'Attendance',
  },
  leaves_replacements: {
    filename: 'pcs-learnsphere-leaves-report',
    title: 'Leaves & Trainer Replacements Report',
    subtitle: 'Student and trainer leave requests with statuses',
    sheetName: 'Leaves',
  },
  certificates_feedback: {
    filename: 'pcs-learnsphere-certificates-report',
    title: 'Certificates Issued Report',
    subtitle: 'Valid and revoked platform credentials',
    sheetName: 'Certificates',
  },
};

export function PaymentsReportsPage() {
  const [tab, setTab] = useState('companies');
  const [reports, setReports] = useState(null);
  const [feedbackData, setFeedbackData] = useState({ feedback: [], averages: {} });
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [attendanceFilters, setAttendanceFilters] = useState({
    date_from: '',
    date_to: '',
    company_id: '',
    institution_id: '',
    course_id: '',
    batch_id: '',
    status: '',
    search: '',
  });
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
      const meta = REPORT_EXPORT_META[tab] || REPORT_EXPORT_META.companies;
      const params = { report: tab };

      if (tab === 'attendance_tasks') {
        Object.entries(attendanceFilters).forEach(([k, v]) => {
          if (String(v || '').trim() !== '') params[k] = v;
        });
      } else {
        if (search) params.search = search;
        if (statusFilter) params.status = statusFilter;
        if (companyFilter) {
          const matchedCompany = (reports?.filter_options?.companies || reports?.company_breakdown || [])
            .find((c) => c.company_name === companyFilter);
          if (matchedCompany?.id) params.company_id = matchedCompany.id;
        }
      }

      const res = await api.get('/super-admin/reports/export', { params, responseType: 'text' });
      const { headers, rows } = parseCsvToTable(res.data);
      if (headers.length === 0) {
        toast.error('No report data available to download.');
        return;
      }

      if (format === 'pdf') {
        downloadTableAsPdf({
          title: meta.title,
          subtitle: meta.subtitle,
          headers,
          rows,
          filename: meta.filename,
        });
        toast.success(`Downloaded ${meta.sheetName} report as PDF.`);
        return;
      }

      downloadTableAsExcel({
        headers,
        rows,
        sheetName: meta.sheetName,
        filename: meta.filename,
      });
      toast.success(`Downloaded ${meta.sheetName} report as Excel.`);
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
        return matchesSearch([c.certificate_number, c.recipient_name, c.user?.name, c.course_name, c.course?.title, c.status], search);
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
    { key: 'companies', label: 'Organizations & Institutions', icon: Building2, count: filteredCompanies.length },
    { key: 'enrollments', label: 'Batch Seats', icon: Users, count: filteredEnrollments.length },
    { key: 'batches', label: 'Batches', icon: Layers, count: filteredBatches.length },
    { key: 'attendance_tasks', label: 'Attendance & Tasks', icon: ClipboardCheck, count: reports.attendance_breakdown?.total_records ?? 0 },
    { key: 'leaves_replacements', label: 'Leaves & Replacements', icon: CalendarOff, count: filteredStudentLeaves.length + filteredTrainerLeaves.length },
    { key: 'certificates_feedback', label: 'Certificates & Feedback', icon: Award, count: filteredCertificates.length },
  ];

  const attendancePct = Number(reports.attendance_breakdown?.attendance_percent ?? 0).toFixed(1);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Reports' }]}
        title="Platform Learning Analytics & Reports"
        subtitle="Real-time organization, batch, student-wise attendance, task marks, leave, trainer replacement, certificate, and feedback analytics."
        actions={
          <DownloadFormatButton
            onSelectExcel={() => handleDownloadReport('excel')}
            onSelectPdf={() => handleDownloadReport('pdf')}
          />
        }
      />

      {/* Analytics Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        <StatCard
          title="Active Batches"
          value={reports.active_batches ?? 0}
          subtitle={`${reports.total_batches ?? 0} total · ${reports.trainer_sharing_count ?? 0} trainer allocations`}
          icon={Layers}
        />
        <StatCard
          title="Certificates Issued"
          value={reports.certificates_issued ?? 0}
          subtitle="Valid QR-verified credentials"
          icon={Award}
        />
        <StatCard
          title="Tasks Completed"
          value={reports.task_stats?.completed ?? 0}
          subtitle={`${reports.task_stats?.submitted ?? 0} pending grading · ${reports.task_stats?.total_tasks ?? 0} daily tasks`}
          icon={CheckSquare}
        />
        <StatCard
          title="Average Marks"
          value={reports.task_stats?.avg_marks ?? 0}
          subtitle={
            (reports.task_stats?.graded_count ?? 0) > 0
              ? `${reports.task_stats.graded_count} graded · ${attendancePct}% attendance avg`
              : `No graded tasks yet · ${attendancePct}% attendance avg`
          }
          icon={BarChart3}
        />
      </div>

      {/* Report Section Tabs */}
      <Tabs items={tabs} activeKey={tab} onChange={setTab} className="w-full" />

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

      {/* Organizations & Institutions */}
      {tab === 'companies' && (
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1FE] bg-[#F8FAFF] px-6 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#11156B]">Organization Activity Summary</h2>
                <p className="text-xs text-slate-500">PCS and partner organizations with active trainers, students, and batches</p>
              </div>
              <Badge tone="navy">{filteredCompanies.length} organizations</Badge>
            </div>
            {filteredCompanies.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={Building2} title="No matching organizations" description="Try adjusting your organization or search filters." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Organization</th>
                      <th className="px-5 py-3">Type</th>
                      <th className="px-5 py-3 text-right">Trainers</th>
                      <th className="px-5 py-3 text-right">Students</th>
                      <th className="px-5 py-3 text-right">Batches</th>
                      <th className="px-5 py-3 text-right">Batch Seats</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {filteredCompanies.map((c) => (
                      <tr key={c.id} className="hover:bg-[#F8FAFF] transition-colors">
                        <td className="px-5 py-3.5 font-bold text-[#11156B]">{c.company_name}</td>
                        <td className="px-5 py-3.5">
                          <Badge tone={c.company_type === 'owner' || c.company_type === 'pcs' ? 'navy' : 'blue'}>
                            {c.company_type === 'owner' || c.company_type === 'pcs' ? 'PCS' : c.company_type}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-right font-semibold text-slate-700">{c.trainers_count}</td>
                        <td className="px-5 py-3.5 text-right font-semibold text-slate-700">{c.students_count}</td>
                        <td className="px-5 py-3.5 text-right font-semibold text-slate-700">{c.batches_count}</td>
                        <td className="px-5 py-3.5 text-right font-bold text-[#2638A8]">{c.enrollments_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1FE] bg-[#F8FAFF] px-6 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#11156B]">Institutions & Internship Groups</h2>
                <p className="text-xs text-slate-500">Registered colleges, institutions, and internship cohorts</p>
              </div>
              <Badge tone="blue">{filteredInstitutions.length} institutions</Badge>
            </div>
            {filteredInstitutions.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={GraduationCap} title="No matching institutions" description="No institution or internship groups match the current filter." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Code</th>
                      <th className="px-5 py-3">Institution / Program</th>
                      <th className="px-5 py-3">Type</th>
                      <th className="px-5 py-3 text-right">Students</th>
                      <th className="px-5 py-3 text-right">Batches</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {filteredInstitutions.map((inst) => (
                      <tr key={inst.id} className="hover:bg-[#F8FAFF] transition-colors">
                        <td className="px-5 py-3.5 font-mono text-[#2638A8]">{inst.institution_code}</td>
                        <td className="px-5 py-3.5 font-bold text-[#11156B]">{inst.name}</td>
                        <td className="px-5 py-3.5 capitalize text-slate-600">{inst.institution_type}</td>
                        <td className="px-5 py-3.5 text-right font-semibold text-slate-700">{inst.students_count}</td>
                        <td className="px-5 py-3.5 text-right font-semibold text-slate-700">{inst.batches_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Batch Seats */}
      {tab === 'enrollments' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1FE] bg-[#F8FAFF] px-6 py-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Student Batch Allocation Report</h2>
              <p className="text-xs text-slate-500">Recent enrollments across PCS and partner organizations</p>
            </div>
            <Badge tone="navy">{filteredEnrollments.length} seats</Badge>
          </div>
          {filteredEnrollments.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={Users} title="No matching batch seats" description="Adjust your search or status filter." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Student</th>
                    <th className="px-5 py-3">Organization / Ownership</th>
                    <th className="px-5 py-3">Course</th>
                    <th className="px-5 py-3">Batch</th>
                    <th className="px-5 py-3 min-w-[140px]">Progress</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1FE]">
                  {filteredEnrollments.map((e) => (
                    <tr key={e.id} className="hover:bg-[#F8FAFF] transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-[#11156B]">{e.user?.name || '—'}</p>
                        {e.user?.user_code && <p className="font-mono text-[10.5px] text-slate-400">{e.user.user_code}</p>}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">{e.company?.company_name || '—'}</td>
                      <td className="px-5 py-3.5 text-slate-700">{e.course?.title || '—'}</td>
                      <td className="px-5 py-3.5 text-slate-700">{e.batch?.name || 'Unassigned'}</td>
                      <td className="px-5 py-3.5">
                        <ProgressBar value={e.progress_percent ?? 0} size="sm" showPercent />
                      </td>
                      <td className="px-5 py-3.5"><Badge status={e.status}>{e.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Batches */}
      {tab === 'batches' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1FE] bg-[#F8FAFF] px-6 py-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Batch & Trainer Allocation Report</h2>
              <p className="text-xs text-slate-500">All configured batches with assigned trainers, seat counts, and sessions</p>
            </div>
            <Badge tone="navy">{filteredBatches.length} batches</Badge>
          </div>
          {filteredBatches.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={Layers} title="No matching batches" description="Adjust your search or status filter." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Batch</th>
                    <th className="px-5 py-3">Course</th>
                    <th className="px-5 py-3">Trainers</th>
                    <th className="px-5 py-3">Students / Sessions</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1FE]">
                  {filteredBatches.map((b) => (
                    <tr key={b.id} className="hover:bg-[#F8FAFF] transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-[#11156B]">{b.name}</p>
                        <p className="font-mono text-[10.5px] text-slate-400">{b.batch_code}</p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">{b.course?.title || '—'}</td>
                      <td className="px-5 py-3.5 text-slate-700">{b.trainers?.map((t) => t.name).join(', ') || 'Unassigned'}</td>
                      <td className="px-5 py-3.5 text-slate-700">{b.enrollments_count} students · {b.live_classes_count} sessions</td>
                      <td className="px-5 py-3.5"><Badge status={b.status}>{b.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Attendance & Tasks (Detailed) */}
      {tab === 'attendance_tasks' && (
        <AttendanceReportSection
          filters={attendanceFilters}
          onFiltersChange={setAttendanceFilters}
          filterOptions={reports.filter_options}
          taskStats={reports.task_stats}
          emailStats={reports.email_delivery_stats}
        />
      )}

      {/* Leaves & Replacements */}
      {tab === 'leaves_replacements' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EDF1FE] bg-[#F8FAFF] px-5 py-3.5">
              <h3 className="font-display text-sm font-bold text-[#11156B]">Recent Leave Requests</h3>
              <Badge tone="blue">{filteredStudentLeaves.length + filteredTrainerLeaves.length}</Badge>
            </div>
            <div className="divide-y divide-[#EDF1FE] px-5 py-2 text-xs">
              {filteredStudentLeaves.length === 0 && filteredTrainerLeaves.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No leave requests match the current filter.</p>
              ) : (
                <>
                  {filteredStudentLeaves.map((l) => (
                    <div key={`sl-${l.id}`} className="flex items-center justify-between gap-2 py-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#11156B] truncate">{l.student?.name || 'Student'} <span className="font-normal text-slate-500">({l.batch?.name || '—'})</span></p>
                        <p className="text-[11px] text-slate-400">Student Leave · {formatDate(l.from_date)}</p>
                      </div>
                      <Badge status={l.status}>{l.status}</Badge>
                    </div>
                  ))}
                  {filteredTrainerLeaves.map((l) => (
                    <div key={`tl-${l.id}`} className="flex items-center justify-between gap-2 py-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#11156B] truncate">{l.trainer?.name || 'Trainer'}</p>
                        <p className="text-[11px] text-slate-400">Trainer Leave · {formatDate(l.from_date)}</p>
                      </div>
                      <Badge status={l.status}>{l.status}</Badge>
                    </div>
                  ))}
                </>
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EDF1FE] bg-[#F8FAFF] px-5 py-3.5">
              <h3 className="font-display text-sm font-bold text-[#11156B]">Trainer Replacement Report</h3>
              <Badge tone="navy">{filteredReplacements.length}</Badge>
            </div>
            <div className="divide-y divide-[#EDF1FE] px-5 py-2 text-xs">
              {filteredReplacements.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No trainer replacements recorded yet.</p>
              ) : (
                filteredReplacements.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#11156B] truncate">{r.batch?.name || 'Batch'}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {r.replacement_trainer?.name || 'Substitute'} covering {r.original_trainer?.name || 'Original'}
                      </p>
                    </div>
                    <Badge status={r.status}>{r.status}</Badge>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Certificates & Feedback */}
      {tab === 'certificates_feedback' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EDF1FE] bg-[#F8FAFF] px-5 py-3.5">
              <h3 className="font-display text-sm font-bold text-[#11156B]">Issued Certificates</h3>
              <Badge tone="success">{filteredCertificates.length}</Badge>
            </div>
            <div className="divide-y divide-[#EDF1FE] px-5 py-2 text-xs">
              {filteredCertificates.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No issued certificates match the current filter.</p>
              ) : (
                filteredCertificates.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#11156B] truncate">
                        <span className="font-mono text-[#2638A8]">{c.certificate_number}</span> — {c.recipient_name || c.user?.name || 'Learner'}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{c.course_name || c.course?.title || 'Course'}</p>
                    </div>
                    <Badge status={c.status}>{c.status}</Badge>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EDF1FE] bg-[#F8FAFF] px-5 py-3.5">
              <div>
                <h3 className="font-display text-sm font-bold text-[#11156B]">Student Course Feedback</h3>
                <p className="text-[11px] text-slate-500">
                  Avg Course: <strong>{feedbackData.averages?.course_rating || 0}/5</strong> · Avg Trainer: <strong>{feedbackData.averages?.trainer_rating || 0}/5</strong>
                </p>
              </div>
              <Badge tone="blue">{filteredFeedback.length}</Badge>
            </div>
            <div className="divide-y divide-[#EDF1FE] px-5 py-2 text-xs">
              {filteredFeedback.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No student feedback submitted yet.</p>
              ) : (
                filteredFeedback.map((f) => (
                  <div key={f.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-[#11156B]">{f.student?.name || 'Student'} · {f.course?.title || 'Course'}</p>
                      <Badge tone="blue">{f.course_rating}/5</Badge>
                    </div>
                    {f.comments && <p className="text-slate-600">{f.comments}</p>}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
