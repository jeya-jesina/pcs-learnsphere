import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarOff,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Grid3X3,
  ListChecks,
  Mail,
  Percent,
  RotateCcw,
  Search,
  Users,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Input, Select } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Pagination } from '../ui/Pagination';
import { ProgressBar } from '../ui/ProgressBar';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

const STATUS_META = {
  present: { label: 'Present', short: 'P', tone: 'success', cellClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  absent: { label: 'Absent', short: 'A', tone: 'danger', cellClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  late: { label: 'Late', short: 'L', tone: 'warning', cellClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  on_leave: { label: 'On Leave', short: 'OL', tone: 'indigo', cellClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
};

function renderStatusBadge(statusKey, label) {
  const meta = STATUS_META[statusKey] || { label: label || statusKey || '—', tone: 'neutral' };
  return <Badge tone={meta.tone}>{label || meta.label}</Badge>;
}

function OrgTypeTag({ type }) {
  if (!type) return null;
  const normalized = String(type).toLowerCase();
  const isPcs = normalized === 'owner' || normalized === 'pcs';
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
        isPcs
          ? 'bg-[#EEF2FF] text-[#2638A8] border border-[#D8E1FB]'
          : 'bg-slate-100 text-slate-600 border border-slate-200'
      }`}
    >
      {isPcs ? 'PCS' : 'Org'}
    </span>
  );
}

function AttendanceSummaryStrip({ summary }) {
  const tiles = [
    {
      label: 'Total Students',
      value: summary?.total_students ?? 0,
      sub: `${summary?.total_records ?? 0} records`,
      icon: Users,
      box: 'bg-[#EEF2FF] text-[#2638A8]',
      accent: 'text-[#11156B]',
    },
    {
      label: 'Present',
      value: summary?.present ?? 0,
      sub: 'Recorded present',
      icon: CheckCircle2,
      box: 'bg-emerald-50 text-emerald-700',
      accent: 'text-emerald-700',
    },
    {
      label: 'Absent',
      value: summary?.absent ?? 0,
      sub: 'Recorded absent',
      icon: XCircle,
      box: 'bg-rose-50 text-rose-700',
      accent: 'text-rose-700',
    },
    {
      label: 'Late',
      value: summary?.late ?? 0,
      sub: 'Arrived late',
      icon: Clock,
      box: 'bg-amber-50 text-amber-700',
      accent: 'text-amber-700',
    },
    {
      label: 'On Leave',
      value: summary?.on_leave ?? 0,
      sub: 'Approved leave',
      icon: CalendarOff,
      box: 'bg-indigo-50 text-indigo-700',
      accent: 'text-indigo-700',
    },
    {
      label: 'Attendance %',
      value: `${Number(summary?.attendance_percent ?? 0).toFixed(1)}%`,
      sub: 'Present + Late / Recorded',
      icon: Percent,
      box: 'bg-[#11156B] text-white',
      accent: 'text-[#11156B]',
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
      {tiles.map((tile) => {
        const Icon = tile.icon;
        return (
          <Card key={tile.label} className="p-4 border-[#E2E7FB]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">{tile.label}</p>
                <p className={`mt-1.5 font-display text-xl font-extrabold ${tile.accent}`}>{tile.value}</p>
                <p className="mt-0.5 text-[11px] text-slate-400 truncate">{tile.sub}</p>
              </div>
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tile.box}`}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export function AttendanceReportSection({
  filters,
  onFiltersChange,
  filterOptions,
  taskStats,
  emailStats,
}) {
  const [subView, setSubView] = useState('records'); // 'records' | 'batch_matrix'
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({
    total_students: 0,
    total_records: 0,
    present: 0,
    absent: 0,
    late: 0,
    on_leave: 0,
    attendance_percent: 0,
  });
  const [pagination, setPagination] = useState({ current_page: 1, per_page: 25, total: 0, last_page: 1 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [matrixBatchId, setMatrixBatchId] = useState('');
  const [matrixData, setMatrixData] = useState(null);
  const [matrixLoading, setMatrixLoading] = useState(false);

  const [historyModal, setHistoryModal] = useState({ open: false, loading: false, data: null });

  const companies = useMemo(() => filterOptions?.companies || [], [filterOptions]);
  const institutions = useMemo(() => filterOptions?.institutions || [], [filterOptions]);
  const courses = useMemo(() => filterOptions?.courses || [], [filterOptions]);
  const allBatches = useMemo(() => filterOptions?.batches || [], [filterOptions]);

  const availableBatches = useMemo(() => {
    return allBatches.filter((b) => {
      if (filters.course_id && String(b.course_id) !== String(filters.course_id)) return false;
      return true;
    });
  }, [allBatches, filters.course_id]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page,
        per_page: 25,
        ...(filters.date_from ? { date_from: filters.date_from } : {}),
        ...(filters.date_to ? { date_to: filters.date_to } : {}),
        ...(filters.company_id ? { company_id: filters.company_id } : {}),
        ...(filters.institution_id ? { institution_id: filters.institution_id } : {}),
        ...(filters.course_id ? { course_id: filters.course_id } : {}),
        ...(filters.batch_id ? { batch_id: filters.batch_id } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.search ? { search: filters.search } : {}),
      };
      const { data } = await api.get('/super-admin/reports/attendance', { params });
      setRows(data.records || []);
      setSummary(data.summary || {
        total_students: 0,
        total_records: 0,
        present: 0,
        absent: 0,
        late: 0,
        on_leave: 0,
        attendance_percent: 0,
      });
      setPagination(data.pagination || { current_page: 1, per_page: 25, total: 0, last_page: 1 });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load detailed attendance report.'));
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  // Keep matrix batch synced when user picks a batch filter or opens batch matrix view
  useEffect(() => {
    if (filters.batch_id) {
      setMatrixBatchId(String(filters.batch_id));
    } else if (!matrixBatchId && availableBatches.length > 0 && subView === 'batch_matrix') {
      setMatrixBatchId(String(availableBatches[0].id));
    }
  }, [filters.batch_id, availableBatches, subView, matrixBatchId]);

  const loadBatchMatrix = useCallback(async (batchId) => {
    if (!batchId) {
      setMatrixData(null);
      return;
    }
    setMatrixLoading(true);
    try {
      const params = {
        ...(filters.date_from ? { date_from: filters.date_from } : {}),
        ...(filters.date_to ? { date_to: filters.date_to } : {}),
        ...(filters.company_id ? { company_id: filters.company_id } : {}),
        ...(filters.institution_id ? { institution_id: filters.institution_id } : {}),
        ...(filters.search ? { search: filters.search } : {}),
      };
      const { data } = await api.get(`/super-admin/reports/attendance/batches/${batchId}`, { params });
      setMatrixData(data);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load batch attendance matrix.'));
      setMatrixData(null);
    } finally {
      setMatrixLoading(false);
    }
  }, [filters.date_from, filters.date_to, filters.company_id, filters.institution_id, filters.search]);

  useEffect(() => {
    if (subView === 'batch_matrix' && matrixBatchId) {
      loadBatchMatrix(matrixBatchId);
    }
  }, [subView, matrixBatchId, loadBatchMatrix]);

  const openStudentHistory = async (studentId) => {
    if (!studentId) return;
    setHistoryModal({ open: true, loading: true, data: null });
    try {
      const params = {
        ...(filters.date_from ? { date_from: filters.date_from } : {}),
        ...(filters.date_to ? { date_to: filters.date_to } : {}),
        ...(filters.batch_id ? { batch_id: filters.batch_id } : {}),
        ...(filters.course_id ? { course_id: filters.course_id } : {}),
      };
      const { data } = await api.get(`/super-admin/reports/attendance/students/${studentId}`, { params });
      setHistoryModal({ open: true, loading: false, data });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load student attendance history.'));
      setHistoryModal({ open: false, loading: false, data: null });
    }
  };

  const updateFilter = (key, value) => {
    setPage(1);
    const next = { ...filters, [key]: value };
    if (key === 'course_id' && filters.batch_id) {
      const stillValid = allBatches.some(
        (b) => String(b.id) === String(filters.batch_id) && (!value || String(b.course_id) === String(value))
      );
      if (!stillValid) next.batch_id = '';
    }
    onFiltersChange(next);
  };

  const clearFilters = () => {
    setPage(1);
    onFiltersChange({
      date_from: '',
      date_to: '',
      company_id: '',
      institution_id: '',
      course_id: '',
      batch_id: '',
      status: '',
      search: '',
    });
  };

  const hasActiveFilters = Object.values(filters).some((v) => String(v || '').trim() !== '');
  const activeSummary = subView === 'batch_matrix' && matrixData?.summary ? matrixData.summary : summary;

  return (
    <div className="space-y-5">
      {/* Database-Driven Attendance Summary Strip */}
      <AttendanceSummaryStrip summary={activeSummary} />

      {/* Filter Panel */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-extrabold text-[#11156B]">Attendance Filters & View</h3>
            <p className="text-[11px] text-slate-500">Filter actual recorded attendance by date range, organization, institution, course, batch, status, or student.</p>
          </div>
          <div className="inline-flex rounded-xl border border-[#E2E7FB] bg-[#F5F7FF] p-1">
            <button
              type="button"
              onClick={() => setSubView('records')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                subView === 'records' ? 'bg-[#11156B] text-white shadow-xs' : 'text-slate-600 hover:text-[#11156B]'
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" />
              Student-wise Attendance
            </button>
            <button
              type="button"
              onClick={() => setSubView('batch_matrix')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                subView === 'batch_matrix' ? 'bg-[#11156B] text-white shadow-xs' : 'text-slate-600 hover:text-[#11156B]'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              Batch-wise Matrix
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input
            type="date"
            label="From Date"
            value={filters.date_from}
            onChange={(e) => updateFilter('date_from', e.target.value)}
            className="py-2 text-xs"
          />
          <Input
            type="date"
            label="To Date"
            value={filters.date_to}
            onChange={(e) => updateFilter('date_to', e.target.value)}
            className="py-2 text-xs"
          />
          <Select
            label="Organization"
            value={filters.company_id}
            onChange={(e) => updateFilter('company_id', e.target.value)}
            className="py-2 text-xs"
          >
            <option value="">All Organizations</option>
            {companies.map((c) => {
              const typeLower = String(c.company_type || '').toLowerCase();
              const typeLabel = typeLower === 'owner' || typeLower === 'pcs' ? 'PCS' : 'Org';
              return (
                <option key={c.id} value={c.id}>
                  {c.company_name} ({typeLabel})
                </option>
              );
            })}
          </Select>
          <Select
            label="Institution"
            value={filters.institution_id}
            onChange={(e) => updateFilter('institution_id', e.target.value)}
            className="py-2 text-xs"
          >
            <option value="">All Institutions</option>
            {institutions.map((inst) => (
              <option key={inst.id} value={inst.id}>
                {inst.name}
              </option>
            ))}
          </Select>
          <Select
            label="Course"
            value={filters.course_id}
            onChange={(e) => updateFilter('course_id', e.target.value)}
            className="py-2 text-xs"
          >
            <option value="">All Courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </Select>
          <Select
            label="Batch"
            value={subView === 'batch_matrix' ? matrixBatchId : filters.batch_id}
            onChange={(e) => {
              const val = e.target.value;
              if (subView === 'batch_matrix') {
                setMatrixBatchId(val);
              }
              updateFilter('batch_id', val);
            }}
            className="py-2 text-xs"
          >
            <option value="">{subView === 'batch_matrix' ? 'Select a Batch' : 'All Batches'}</option>
            {availableBatches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.batch_code})
              </option>
            ))}
          </Select>
          <Select
            label="Attendance Status"
            value={filters.status}
            onChange={(e) => updateFilter('status', e.target.value)}
            disabled={subView === 'batch_matrix'}
            className="py-2 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            <option value="late">Late</option>
            <option value="on_leave">On Leave</option>
          </Select>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label="Search Student / Topic"
                icon={Search}
                placeholder="Name, ID, topic..."
                value={filters.search}
                onChange={(e) => updateFilter('search', e.target.value)}
                className="py-2 text-xs"
              />
            </div>
            {hasActiveFilters && (
              <Button type="button" variant="outline" size="sm" onClick={clearFilters} className="h-[34px] shrink-0" title="Clear filters">
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Main Attendance View */}
      {subView === 'records' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1FE] bg-[#F8FAFF] px-5 py-3.5">
            <div>
              <h3 className="font-display text-sm font-extrabold text-[#11156B]">Student-wise Attendance Records</h3>
              <p className="text-[11px] text-slate-500">
                Showing actual recorded entries only. Unrecorded sessions are never assumed Absent.
              </p>
            </div>
            <Badge tone="navy">{pagination.total} records</Badge>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">Loading attendance records...</div>
          ) : rows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={ClipboardCheck}
                title="No attendance records found"
                description="Try adjusting your date range, organization, batch, course, status, or search filters."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3 whitespace-nowrap">Student Name</th>
                      <th className="px-4 py-3 whitespace-nowrap">Student ID</th>
                      <th className="px-4 py-3 whitespace-nowrap">Organization / Institution</th>
                      <th className="px-4 py-3 whitespace-nowrap">Batch</th>
                      <th className="px-4 py-3 whitespace-nowrap">Course</th>
                      <th className="px-4 py-3 whitespace-nowrap">Class Date</th>
                      <th className="px-4 py-3 whitespace-nowrap">Class Topic / Day</th>
                      <th className="px-4 py-3 whitespace-nowrap">Attendance Status</th>
                      <th className="px-4 py-3 whitespace-nowrap">Recorded Time</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">History</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {rows.map((row) => (
                      <tr key={row.id} className="hover:bg-[#F8FAFF] transition-colors">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openStudentHistory(row.student_id)}
                            className="font-bold text-[#11156B] hover:text-[#2638A8] hover:underline text-left cursor-pointer"
                          >
                            {row.student_name}
                          </button>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-[#2638A8] whitespace-nowrap">
                          {row.student_code}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <OrgTypeTag type={row.organization_type} />
                            <span className="text-slate-700">{row.organization_display}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-semibold text-[#171A35]">{row.batch_name}</p>
                          {row.batch_code && <p className="text-[10.5px] font-mono text-slate-400">{row.batch_code}</p>}
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{row.course_title}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                          {row.class_date ? formatDate(row.class_date) : '—'}
                        </td>
                        <td className="px-4 py-3 max-w-[230px]">
                          <p className="truncate font-medium text-[#171A35]" title={row.class_topic}>
                            {row.class_topic}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {renderStatusBadge(row.status_key, row.status_label)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.recorded_at ? (
                            <div>
                              <p className="text-slate-700">{formatDate(row.recorded_at, true)}</p>
                              <p className="text-[10px] text-slate-400">
                                {row.recorded_source === 'joined' ? 'Student Join' : 'Trainer Marked'}
                              </p>
                            </div>
                          ) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <Button size="sm" variant="outline" onClick={() => openStudentHistory(row.student_id)}>
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Pagination
                currentPage={pagination.current_page}
                totalItems={pagination.total}
                pageSize={pagination.per_page}
                onPageChange={(nextPage) => setPage(nextPage)}
              />
            </>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1FE] bg-[#F8FAFF] px-5 py-3.5">
            <div>
              <h3 className="font-display text-sm font-extrabold text-[#11156B]">
                Batch-wise Attendance Matrix {matrixData?.batch ? `— ${matrixData.batch.name}` : ''}
              </h3>
              <p className="text-[11px] text-slate-500">
                P = Present · A = Absent · L = Late · OL = On Leave · — = Not Recorded
              </p>
            </div>
            {matrixData?.summary && (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#11156B]">
                <Badge tone="blue">{matrixData.summary.enrolled_students} enrolled</Badge>
                <Badge tone="navy">{matrixData.summary.sessions_count} sessions</Badge>
                <Badge tone="success">{Number(matrixData.summary.attendance_percent ?? 0).toFixed(1)}% batch avg</Badge>
              </div>
            )}
          </div>

          {!matrixBatchId ? (
            <div className="p-6">
              <EmptyState icon={Calendar} title="Select a batch" description="Choose a batch from the filter bar above to view the student-by-session attendance matrix." />
            </div>
          ) : matrixLoading ? (
            <div className="py-12 text-center text-xs text-slate-500">Loading batch attendance matrix...</div>
          ) : !matrixData || matrixData.students?.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={Users} title="No enrolled students found" description="Try clearing organization or search filters for this batch." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap sticky left-0 bg-[#F6F8FC] z-10 border-r border-[#E2E7FB]">Student</th>
                    <th className="px-3 py-3 whitespace-nowrap">Organization</th>
                    {(matrixData.sessions || []).map((session) => (
                      <th key={session.id} className="px-2.5 py-3 text-center whitespace-nowrap" title={`${session.label}: ${session.topic || ''} (${session.class_date || ''})`}>
                        <div className="text-[#11156B]">{session.label}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {session.class_date ? session.class_date.slice(5) : ''}
                        </div>
                      </th>
                    ))}
                    <th className="px-3 py-3 text-center whitespace-nowrap">Present</th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">Absent</th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">Attendance %</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">History</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1FE]">
                  {matrixData.students.map((st) => (
                    <tr key={st.student_id} className="hover:bg-[#F8FAFF]">
                      <td className="px-4 py-3 whitespace-nowrap sticky left-0 bg-white z-10 border-r border-[#EDF1FE]">
                        <button
                          type="button"
                          onClick={() => openStudentHistory(st.student_id)}
                          className="text-left cursor-pointer"
                        >
                          <p className="font-bold text-[#11156B] hover:text-[#2638A8] hover:underline">{st.student_name}</p>
                          <p className="text-[10.5px] font-mono text-slate-400">{st.student_code}</p>
                        </button>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <OrgTypeTag type={st.organization_type} />
                          <span className="text-slate-700">{st.organization_name}</span>
                        </div>
                      </td>
                      {(matrixData.sessions || []).map((session) => {
                        const statusKey = st.session_statuses?.[String(session.id)] || null;
                        const meta = statusKey ? STATUS_META[statusKey] : null;
                        return (
                          <td key={session.id} className="px-2 py-2.5 text-center">
                            {meta ? (
                              <span
                                title={`${meta.label} — ${session.topic || session.label}`}
                                className={`inline-flex h-6 min-w-7 items-center justify-center rounded-md border px-1.5 text-[10px] font-bold ${meta.cellClass}`}
                              >
                                {meta.short}
                              </span>
                            ) : (
                              <span className="text-slate-300" title="Not recorded">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-3 text-center font-bold text-emerald-700">{st.counts.present}</td>
                      <td className="px-3 py-3 text-center font-bold text-rose-700">{st.counts.absent}</td>
                      <td className="px-3 py-3 text-center min-w-[110px]">
                        <ProgressBar value={st.counts.attendance_percent} size="sm" showPercent />
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <Button size="sm" variant="outline" onClick={() => openStudentHistory(st.student_id)}>
                          Details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Preserved Task Completion & Email Delivery Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
              <ClipboardCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-[#11156B]">Task Completion & Marks Summary</h3>
              <p className="text-[11px] text-slate-500">Live daily task submission and grading statistics</p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
              <p className="text-[10px] font-bold uppercase text-slate-500">Daily Tasks</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{taskStats?.total_tasks ?? 0}</p>
            </div>
            <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-3">
              <p className="text-[10px] font-bold uppercase text-amber-700">Pending Grading</p>
              <p className="mt-1 font-display text-lg font-extrabold text-amber-800">{taskStats?.submitted ?? 0}</p>
            </div>
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-700">Completed</p>
              <p className="mt-1 font-display text-lg font-extrabold text-emerald-800">{taskStats?.completed ?? 0}</p>
            </div>
            <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
              <p className="text-[10px] font-bold uppercase text-slate-500">Avg Marks</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#2638A8]">{taskStats?.avg_marks ?? 0}</p>
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-[#11156B]">Email Delivery Summary</h3>
              <p className="text-[11px] text-slate-500">Platform notification dispatch outcomes</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-700">Sent</p>
              <p className="mt-1 font-display text-lg font-extrabold text-emerald-800">{emailStats?.sent ?? 0}</p>
            </div>
            <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3">
              <p className="text-[10px] font-bold uppercase text-rose-700">Failed</p>
              <p className="mt-1 font-display text-lg font-extrabold text-rose-800">{emailStats?.failed ?? 0}</p>
            </div>
            <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
              <p className="text-[10px] font-bold uppercase text-slate-500">Logged Only</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{emailStats?.logged_only ?? 0}</p>
            </div>
          </div>
        </Card>
      </div>

      {/* Student Attendance History Modal */}
      <Modal
        open={historyModal.open}
        onClose={() => setHistoryModal({ open: false, loading: false, data: null })}
        title={historyModal.data?.student ? `${historyModal.data.student.name} — Attendance History` : 'Student Attendance History'}
        subtitle={
          historyModal.data?.student
            ? `${historyModal.data.student.user_code || ''}${historyModal.data.student.organization_name ? ` · ${historyModal.data.student.organization_name}` : ''}${historyModal.data.student.institution_name ? ` · ${historyModal.data.student.institution_name}` : ''}`
            : 'Loading student record...'
        }
        maxWidth="max-w-4xl"
      >
        {historyModal.loading ? (
          <div className="py-10 text-center text-xs text-slate-500">Loading attendance history...</div>
        ) : historyModal.data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3">
                <p className="text-[10px] font-bold uppercase text-slate-500">Classes</p>
                <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{historyModal.data.summary.total_classes_conducted}</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-[10px] font-bold uppercase text-emerald-700">Present</p>
                <p className="mt-1 font-display text-lg font-extrabold text-emerald-800">{historyModal.data.summary.present}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                <p className="text-[10px] font-bold uppercase text-rose-700">Absent</p>
                <p className="mt-1 font-display text-lg font-extrabold text-rose-800">{historyModal.data.summary.absent}</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-[10px] font-bold uppercase text-amber-700">Late</p>
                <p className="mt-1 font-display text-lg font-extrabold text-amber-800">{historyModal.data.summary.late}</p>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
                <p className="text-[10px] font-bold uppercase text-indigo-700">On Leave</p>
                <p className="mt-1 font-display text-lg font-extrabold text-indigo-800">{historyModal.data.summary.on_leave}</p>
              </div>
              <div className="rounded-xl border border-[#11156B]/20 bg-[#EEF2FF] p-3">
                <p className="text-[10px] font-bold uppercase text-[#2638A8]">Attendance %</p>
                <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{Number(historyModal.data.summary.attendance_percent).toFixed(1)}%</p>
              </div>
            </div>

            {historyModal.data.history?.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No recorded attendance entries match the selected filters.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#E2E7FB]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3.5 py-2.5">Date</th>
                      <th className="px-3.5 py-2.5">Class Topic / Day</th>
                      <th className="px-3.5 py-2.5">Batch</th>
                      <th className="px-3.5 py-2.5">Course</th>
                      <th className="px-3.5 py-2.5">Status</th>
                      <th className="px-3.5 py-2.5">Recorded Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {historyModal.data.history.map((item) => (
                      <tr key={item.id} className="hover:bg-[#F8FAFF]">
                        <td className="px-3.5 py-2.5 whitespace-nowrap">{item.class_date ? formatDate(item.class_date) : '—'}</td>
                        <td className="px-3.5 py-2.5 font-medium text-[#11156B]">{item.class_topic}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">{item.batch_name}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">{item.course_title}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">{renderStatusBadge(item.status_key, item.status_label)}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-600">{item.recorded_at ? formatDate(item.recorded_at, true) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
