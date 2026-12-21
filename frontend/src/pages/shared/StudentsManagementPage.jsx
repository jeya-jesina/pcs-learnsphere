import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, GraduationCap, MailWarning, Plus, RefreshCw, Search, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { DownloadFormatButton } from '../../components/ui/DownloadFormatButton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { downloadTableAsExcel, downloadTableAsPdf } from '../../utils/exportData';
import { getApiErrorMessage } from '../../utils/formatters';

function getStudentCompanyLabel(s) {
  return s.institution?.company_name || s.company?.company_name || s.institution?.college_name || s.institution?.name || '';
}

function getStudentTypeLabel(s) {
  if (s.institution?.institution_type === 'college_management' || s.company?.organization_type === 'College') {
    return 'College Management';
  }
  if (s.institution?.institution_type === 'institution' || s.management_type === 'institution') {
    return 'Institution';
  }
  if (s.management_type === 'super_admin_managed') {
    return 'Super Admin Managed';
  }
  return s.management_type ? s.management_type.replace(/_/g, ' ') : '';
}

export function StudentsManagementPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';

  const [students, setStudents] = useState([]);
  const [studentTab, setStudentTab] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCsv, setBulkCsv] = useState('Priya Nair,priya@company.com,9840012345,Software Engineer');
  const [emailAlert, setEmailAlert] = useState(() => location.state?.emailAlert || null);
  const [resending, setResending] = useState(false);
  const [saving, setSaving] = useState(false);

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
      const res = await api.get(`${baseApi}/users`, { params: { role: 'student' } });
      const list = (res.data.users || []).filter((u) => u.role?.name === 'student');
      setStudents(list);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseApi]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      const isOrgStud = s.company?.company_type === 'organization';
      if (isSuperAdmin && studentTab === 'pcs' && isOrgStud) return false;
      if (isSuperAdmin && studentTab === 'organization' && !isOrgStud) return false;
      if (
        q &&
        !`${s.name} ${s.email || ''} ${s.phone || ''} ${s.user_code || ''} ${s.college_name || ''} ${s.degree || ''} ${s.course?.title || ''} ${s.purpose_of_joining || ''} ${getStudentCompanyLabel(s)} ${getStudentTypeLabel(s)}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, isSuperAdmin, studentTab, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const openCreate = () => {
    navigate(`${basePath}/students/new`);
  };

  const handleBulkImport = async (e) => {
    e.preventDefault();
    const lines = bulkCsv.split('\n').map((l) => l.trim()).filter(Boolean);
    const members = lines.map((line) => {
      const [name, email, phone, job_title] = line.split(',').map((s) => (s || '').trim());
      return { role: 'student', name, email, phone, job_title };
    }).filter((m) => m.name && m.email);

    if (members.length === 0) {
      toast.error('Please enter at least one valid row: Name,Email,Phone,Title');
      return;
    }

    setSaving(true);
    try {
      const { data } = await api.post('/organization/users/bulk-import', { members });
      toast.success(data.message);
      setBulkOpen(false);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRetryEmail = async () => {
    if (!emailAlert?.emailLogId) return;
    setResending(true);
    try {
      const { data } = await api.post(`${baseApi}/email-logs/${emailAlert.emailLogId}/resend`);
      toast.success(data.message);
      setEmailAlert(null);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const buildStudentsExportPayload = () => {
    const headers = [
      'S.No',
      'Student ID',
      'Student Name',
      'Email',
      'Phone',
      ...(isSuperAdmin ? ['Company / Institution', 'Student Type'] : []),
      'College Name',
      'Degree',
      'Course',
      'Purpose of Joining',
      'Batches',
      'Status',
    ];

    const rows = filtered.map((s, index) => {
      const isOrgStud = s.company?.company_type === 'organization';
      const companyLabel = getStudentCompanyLabel(s);
      const studentTypeLabel = getStudentTypeLabel(s);
      const emailValue = isSuperAdmin && isOrgStud ? 'Not Shared' : (s.email || '');
      const phoneValue = isSuperAdmin && isOrgStud ? 'Not Shared' : (s.phone || '');

      return [
        index + 1,
        s.user_code || '',
        s.name || '',
        emailValue,
        phoneValue,
        ...(isSuperAdmin ? [companyLabel, studentTypeLabel] : []),
        s.college_name || '',
        s.degree || '',
        s.course?.title || '',
        s.purpose_of_joining || '',
        s.enrollments_count ?? 0,
        s.status || '',
      ];
    });

    const scopeName = isSuperAdmin && studentTab !== 'all' ? `${studentTab}_students` : 'all_students';
    const safeScope = scopeName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'students';
    const dateStr = new Date().toISOString().slice(0, 10);

    return {
      headers,
      rows,
      filename: `students_${safeScope}_${dateStr}`,
    };
  };

  const handleDownloadStudents = (format) => {
    if (filtered.length === 0) {
      toast.error('No students available to download.');
      return;
    }

    const { headers, rows, filename } = buildStudentsExportPayload();
    if (format === 'pdf') {
      downloadTableAsPdf({
        title: 'Student Management Report',
        subtitle: isSuperAdmin && studentTab !== 'all' ? `Scope: ${studentTab} students` : 'Scope: All students',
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
        breadcrumbs={[{ label: 'Dashboard', to: `${basePath}/dashboard` }, { label: 'Student Management' }]}
        title="Student Management"
        subtitle="Create student accounts, track enrollments, and manage Student IDs."
        actions={
          <div className="flex flex-wrap gap-2">
            {!isSuperAdmin && (
              <Button variant="outline" onClick={() => setBulkOpen(true)}>
                <Upload className="h-4 w-4" /> Bulk Import CSV
              </Button>
            )}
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
                  Student {emailAlert.name} ({emailAlert.userCode}) created, but credential email to {emailAlert.email} did not deliver via SMTP.
                </p>
                <p className="text-amber-800">{emailAlert.error}</p>
              </div>
            </div>
            {emailAlert.emailLogId && (
              <Button size="sm" variant="secondary" loading={resending} onClick={handleRetryEmail}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry Email
              </Button>
            )}
          </div>
        </Card>
      )}

      <Card className="p-3 sm:p-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {isSuperAdmin && (
            <Tabs
              activeKey={studentTab}
              onChange={(k) => { setStudentTab(k); setPage(1); }}
              className="shrink-0"
              items={[
                { key: 'all', label: `All Students (${students.length})` },
                { key: 'pcs', label: `PCS Students (${students.filter((s) => s.company?.company_type !== 'organization').length})` },
                { key: 'organization', label: `Organization Students (${students.filter((s) => s.company?.company_type === 'organization').length})` },
              ]}
            />
          )}
          <div className="w-full lg:flex-1 min-w-0">
            <Input
              icon={Search}
              placeholder="Search student name, Student ID, email, college, or degree..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              aria-label="Search students"
            />
          </div>
        </div>
      </Card>

        {filtered.length === 0 ? (
          <EmptyState icon={GraduationCap} title="No students found" description="Add students to issue their Student ID and enroll them in training batches." />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Student & ID</th>
                    <th className="px-4 py-3 font-semibold">Email</th>
                    <th className="px-4 py-3 font-semibold">Phone Number</th>
                    {isSuperAdmin && <th className="px-4 py-3 font-semibold">Institution / college</th>}
                    <th className="px-4 py-3 font-semibold">Course</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1FE]">
                  {paged.map((s) => {
                    const isOrgStud = isSuperAdmin && s.company?.company_type === 'organization';
                    return (
                    <tr key={s.id} className="hover:bg-[#F8FAFF]">
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="font-bold text-[#11156B]">{s.name}</p>
                        <p className="font-mono text-[11px] text-[#2638A8]">{s.user_code}</p>
                      </td>
                      <td className="px-4 py-3.5 text-[#171A35] whitespace-nowrap">
                        {isOrgStud ? (s.email || <span className="text-slate-400">Not Shared</span>) : (s.email || '—')}
                      </td>
                      <td className="px-4 py-3.5 text-[#171A35] whitespace-nowrap">
                        {isOrgStud ? (s.phone || <span className="text-slate-400">Not Shared</span>) : (s.phone || '—')}
                      </td>
                      {isSuperAdmin && (
                        <td className="px-4 py-3.5 text-slate-700">
                          <p className="font-medium text-[#171A35]">{getStudentCompanyLabel(s) || '—'}</p>
                        </td>
                      )}
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-[#171A35]">{s.course?.title || '—'}</p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <Badge status={s.status}>{s.status}</Badge>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <Link
                          to={`${basePath}/students/${s.id}`}
                          aria-label={`View details for ${s.name}`}
                          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[#d7defa] bg-white px-2.5 text-xs font-semibold text-[#2638A8] transition-all duration-150 hover:border-[#4F6BED] hover:bg-[#F5F7FF] hover:text-[#11156B] focus:outline-none focus:ring-2 focus:ring-[#4F6BED]/40"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          <span>View</span>
                        </Link>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
          </Card>
        )}

      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Import Students (CSV)" subtitle="Format: Name, Email, Phone (10 digits), Title (one per line)">
        <form onSubmit={handleBulkImport} className="space-y-4">
          <Textarea label="Student CSV Lines" rows={6} placeholder="Priya Nair,priya@company.com,9840012345,Software Engineer" value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Import Students</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
