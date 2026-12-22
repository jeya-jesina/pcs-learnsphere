import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, GraduationCap, MailWarning, Plus, RefreshCw, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { DownloadFormatButton } from '../../components/ui/DownloadFormatButton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { downloadTableAsExcel, downloadTableAsPdf } from '../../utils/exportData';
import { getApiErrorMessage } from '../../utils/formatters';

export function OrganizationStudentsPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [emailAlert, setEmailAlert] = useState(() => location.state?.emailAlert || null);

  useEffect(() => {
    if (location.state?.emailAlert) {
      setEmailAlert(location.state.emailAlert);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.pathname, location.state, navigate]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const usersRes = await api.get('/organization/users', { params: { role: 'student' } });
      const list = (usersRes.data.users || []).filter((u) => u.role?.name === 'student');
      setStudents(list);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (
        q &&
        !`${s.name} ${s.email} ${s.phone || ''} ${s.user_code || ''} ${s.college_name || ''} ${s.degree || ''} ${s.course?.title || ''} ${s.purpose_of_joining || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const openCreate = () => {
    navigate('/organization/students/new');
  };

  const handleDownloadStudents = (format) => {
    if (filtered.length === 0) {
      toast.error('No students available to download.');
      return;
    }

    const headers = [
      'S.No',
      'Student ID',
      'Student Name',
      'Email',
      'Phone',
      'College Name',
      'Degree',
      'Course',
      'Purpose of Joining',
      'Batch',
      'Status',
    ];

    const rows = filtered.map((s, index) => {
      const activeBatch = (s.enrollments || []).find((e) => e.batch)?.batch;
      return [
        index + 1,
        s.user_code || '',
        s.name || '',
        s.email || '',
        s.phone || '',
        s.college_name || '',
        s.degree || '',
        s.course?.title || '',
        s.purpose_of_joining || '',
        activeBatch?.name || 'Unassigned',
        s.status || '',
      ];
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `organization_students_${dateStr}`;

    if (format === 'pdf') {
      downloadTableAsPdf({
        title: 'Student Management Report',
        subtitle: 'Organization students list',
        headers,
        rows,
        filename,
      });
      toast.success(`Downloaded ${filtered.length} student${filtered.length === 1 ? '' : 's'} as PDF.`);
      return;
    }

    downloadTableAsExcel({
      headers,
      rows,
      sheetName: 'Students',
      filename,
    });
    toast.success(`Downloaded ${filtered.length} student${filtered.length === 1 ? '' : 's'} as Excel.`);
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/organization/dashboard' }, { label: 'Student Management' }]}
        title="Student Management"
        subtitle="Create student accounts, track enrollments, and manage Student IDs."
        actions={
          <div className="flex flex-wrap gap-2">
            <DownloadFormatButton
              onSelectExcel={() => handleDownloadStudents('excel')}
              onSelectPdf={() => handleDownloadStudents('pdf')}
              disabled={filtered.length === 0}
            />
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> Add Student
            </Button>
          </div>
        }
      />

      {emailAlert && (
        <Card className="p-4 border-amber-300 bg-amber-50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <MailWarning className="h-5 w-5 text-amber-700 shrink-0" />
              <div>
                <p className="font-bold">
                  Student {emailAlert.name} ({emailAlert.userCode}) saved, but credential email to {emailAlert.email} did not deliver via SMTP.
                </p>
                <p className="text-amber-800">{emailAlert.error}</p>
              </div>
            </div>
            {emailAlert.emailLogId && (
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  try {
                    const { data } = await api.post(`/organization/email-logs/${emailAlert.emailLogId}/resend`);
                    toast.success(data.message);
                    setEmailAlert(null);
                  } catch (err) {
                    toast.error(getApiErrorMessage(err));
                  }
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry Email
              </Button>
            )}
          </div>
        </Card>
      )}

      <Card className="p-3 sm:p-4">
        <Input
          icon={Search}
          placeholder="Search student name, Student ID, email, college, or degree..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          aria-label="Search students"
        />
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No students found"
          description="Add students to issue their Student ID and enroll them in training batches."
          action={<Button onClick={openCreate}><Plus className="h-4 w-4" /> Add Student</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Student & ID</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Phone Number</th>
                  <th className="px-4 py-3 font-semibold">Course</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <p className="font-bold text-[#11156B]">{s.name}</p>
                      <p className="font-mono text-[11px] text-[#2638A8]">{s.user_code}</p>
                    </td>
                    <td className="px-4 py-3.5 text-[#171A35] whitespace-nowrap">
                      {s.email || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-[#171A35] whitespace-nowrap">
                      {s.phone || '—'}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-[#171A35]">{s.course?.title || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <Badge status={s.status}>{s.status}</Badge>
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <Link
                        to={`/organization/students/${s.id}`}
                        aria-label={`View details for ${s.name}`}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[#d7defa] bg-white px-2.5 text-xs font-semibold text-[#2638A8] transition-all duration-150 hover:border-[#4F6BED] hover:bg-[#F5F7FF] hover:text-[#11156B] focus:outline-none focus:ring-2 focus:ring-[#4F6BED]/40"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                        <span>View</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

    </div>
  );
}
