import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowUpRight, GraduationCap, MailWarning, Plus, RefreshCw, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { DownloadFormatButton } from '../../components/ui/DownloadFormatButton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { downloadTableAsExcel, downloadTableAsPdf } from '../../utils/exportData';
import { getApiErrorMessage } from '../../utils/formatters';

export function OrganizationStudentsPage({ initialMode = 'list' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { userId: editRouteUserId } = useParams();

  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(initialMode === 'create' || initialMode === 'edit');
  const [editingStudent, setEditingStudent] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [emailAlert, setEmailAlert] = useState(null);
  const [saving, setSaving] = useState(false);

  const emptyForm = {
    name: '',
    college_name: '',
    email: '',
    phone: '',
    degree: '',
    course_id: '',
    purpose_of_joining: 'Internship',
  };
  const [form, setForm] = useState(emptyForm);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (formErrors[key]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, coursesRes] = await Promise.all([
        api.get('/organization/users', { params: { role: 'student' } }),
        api.get('/courses', { params: { catalog: 1 } }),
      ]);
      const list = (usersRes.data.users || []).filter((u) => u.role?.name === 'student');
      const courseList = coursesRes.data.courses || [];
      setStudents(list);
      setCourses(courseList);
      setForm((p) => (!p.course_id && courseList.length ? { ...p, course_id: String(courseList[0].id) } : p));

      if (initialMode === 'edit' && editRouteUserId) {
        const target = list.find((s) => String(s.id) === String(editRouteUserId));
        if (target) {
          setEditingStudent(target);
          setForm({
            name: target.name || '',
            college_name: target.college_name || '',
            email: target.email || '',
            phone: target.phone || '',
            degree: target.degree || '',
            course_id: String(target.course_id || courseList[0]?.id || ''),
            purpose_of_joining: target.purpose_of_joining || 'Internship',
          });
          setModalOpen(true);
        }
      }
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [initialMode, editRouteUserId]);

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

  const closeModal = () => {
    setModalOpen(false);
    setFormErrors({});
    if (initialMode !== 'list') {
      navigate(location.state?.returnTo || '/organization/students');
    }
  };

  const openCreate = () => {
    setEditingStudent(null);
    setFormErrors({});
    setForm({
      ...emptyForm,
      course_id: courses[0]?.id ? String(courses[0].id) : '',
    });
    setModalOpen(true);
  };

  const validateForm = () => {
    const errors = {};
    if (!form.name.trim()) errors.name = 'Student name is required.';
    if (!form.college_name.trim()) errors.college_name = 'College name is required.';
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errors.email = 'Valid email address is required.';
    }
    const digits = form.phone.replace(/\D/g, '');
    if (!form.phone.trim() || digits.length < 10 || digits.length > 15) {
      errors.phone = 'Valid 10 to 15 digit phone number is required.';
    }
    if (!form.degree.trim()) errors.degree = 'Degree is required.';
    if (!form.course_id) errors.course_id = 'Please select a Course.';
    if (!['Internship', 'Project', 'Course'].includes(form.purpose_of_joining)) {
      errors.purpose_of_joining = 'Purpose of joining must be Internship, Project, or Course.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveStudent = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSaving(true);
    try {
      const payload = {
        role: 'student',
        name: form.name.trim(),
        college_name: form.college_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        degree: form.degree.trim(),
        course_id: Number(form.course_id),
        purpose_of_joining: form.purpose_of_joining,
      };

      if (editingStudent) {
        const { data } = await api.put(`/organization/users/${editingStudent.id}`, payload);
        toast.success(data.message);
      } else {
        const { data } = await api.post('/organization/users', payload);
        if (data.email_delivery?.sent) {
          toast.success(data.message);
          setEmailAlert(null);
        } else {
          toast.error(data.message);
          setEmailAlert({
            name: data.user?.name,
            userCode: data.user?.user_code,
            email: data.user?.email,
            error: data.email_delivery?.message,
            emailLogId: data.email_delivery?.email_log?.id,
          });
        }
      }

      closeModal();
      loadData();
    } catch (err) {
      const apiErrors = err?.response?.data?.errors;
      if (apiErrors && typeof apiErrors === 'object') {
        const mapped = {};
        Object.entries(apiErrors).forEach(([k, v]) => {
          if (Array.isArray(v) && v[0]) mapped[k] = v[0];
        });
        setFormErrors((prev) => ({ ...prev, ...mapped }));
      }
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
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

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editingStudent ? `Edit Student — ${editingStudent.name}` : 'Create Organization Student'}
        subtitle={editingStudent ? `Student ID: ${editingStudent.user_code}` : 'Generates a unique Student ID, sends setup instructions by email, and queues student for Super Admin batch allocation.'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveStudent} className="space-y-3.5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Student Name"
              placeholder="e.g., Aarav Krishnan"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              error={formErrors.name}
              required
            />
            <Input
              label="College Name"
              placeholder="e.g., Anna University"
              value={form.college_name}
              onChange={(e) => updateField('college_name', e.target.value)}
              error={formErrors.college_name}
              required
            />
            <Input
              label="Email"
              type="email"
              placeholder="student@college.edu"
              value={form.email}
              onChange={(e) => updateField('email', e.target.value)}
              error={formErrors.email}
              required
            />
            <Input
              label="Phone Number"
              type="tel"
              placeholder="+91 98400 12345"
              value={form.phone}
              onChange={(e) => updateField('phone', e.target.value)}
              error={formErrors.phone}
              required
            />
            <div>
              <Input
                label="Degree"
                list="org-student-degree-options"
                placeholder="e.g., B.E. CSE / B.Tech IT / MCA"
                value={form.degree}
                onChange={(e) => updateField('degree', e.target.value)}
                error={formErrors.degree}
                required
              />
              <datalist id="org-student-degree-options">
                <option value="B.E." />
                <option value="B.Tech" />
                <option value="B.Sc" />
                <option value="BCA" />
                <option value="MCA" />
                <option value="M.Sc" />
                <option value="M.E." />
                <option value="M.Tech" />
                <option value="MBA" />
              </datalist>
            </div>
            <Select
              label="Purpose of Joining"
              value={form.purpose_of_joining}
              onChange={(e) => updateField('purpose_of_joining', e.target.value)}
              error={formErrors.purpose_of_joining}
              required
            >
              <option value="Internship">Internship</option>
              <option value="Project">Project</option>
              <option value="Course">Course</option>
            </Select>
          </div>

          <Select
            label="Course Details"
            value={form.course_id}
            onChange={(e) => updateField('course_id', e.target.value)}
            error={formErrors.course_id}
            required
          >
            <option value="">Select Course...</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} {c.course_code ? `(${c.course_code})` : ''}
              </option>
            ))}
          </Select>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={closeModal}>Cancel</Button>
            <Button type="submit" loading={saving}>
              {editingStudent ? 'Save Changes' : 'Create Student & Email Credentials'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
