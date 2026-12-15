import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, Edit3, Eye, GraduationCap, MailWarning, Plus, RefreshCw, Search, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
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

function matchesOwnershipFilter(s, ownershipFilter) {
  if (!ownershipFilter) return true;
  const isCollege = s.institution?.institution_type === 'college_management' || s.company?.organization_type === 'College';
  if (ownershipFilter === 'college_management') return isCollege;
  if (ownershipFilter === 'institution') {
    return !isCollege && (s.institution?.institution_type === 'institution' || s.management_type === 'institution');
  }
  return (s.management_type || 'organization') === ownershipFilter;
}

export function StudentsManagementPage({ initialMode = 'list' }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { userId: editRouteUserId } = useParams();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';

  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [studentTab, setStudentTab] = useState('all');
  const [companyFilter, setCompanyFilter] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(initialMode === 'create' || initialMode === 'edit');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCsv, setBulkCsv] = useState('Priya Nair,priya@company.com,+91 98400 12345,Software Engineer');
  const [editingStudent, setEditingStudent] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [emailAlert, setEmailAlert] = useState(null);
  const [resending, setResending] = useState(false);
  const [saving, setSaving] = useState(false);

  const emptyForm = {
    name: '',
    college_name: '',
    email: '',
    phone: '',
    degree: '',
    course_id: '',
    purpose_of_joining: '',
    job_title: 'Learner',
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
      const reqs = [
        api.get(`${baseApi}/users`, { params: { role: 'student' } }),
        api.get('/courses'),
      ];
      if (isSuperAdmin) {
        reqs.push(api.get('/super-admin/companies'));
      }
      const res = await Promise.all(reqs);
      const list = (res[0].data.users || []).filter((u) => u.role?.name === 'student');
      const courseList = res[1].data.courses || [];
      setStudents(list);
      setCourses(courseList);
      const compList = isSuperAdmin && res[2] ? (res[2].data.companies || []) : [];
      setCompanies(compList);
      setForm((p) => ({
        ...p,
        course_id: !p.course_id && courseList.length ? String(courseList[0].id) : p.course_id,
      }));

      if (initialMode === 'edit' && editRouteUserId) {
        const target = list.find((s) => String(s.id) === String(editRouteUserId));
        if (target) {
          setEditingStudent(target);
          setFormErrors({});
          setForm({
            name: target.name || '',
            college_name: target.college_name || '',
            email: target.email || '',
            phone: target.phone || '',
            degree: target.degree || '',
            course_id: String(target.course_id || courseList[0]?.id || ''),
            purpose_of_joining: target.purpose_of_joining || '',
            job_title: target.job_title || 'Learner',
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
  }, [baseApi, isSuperAdmin, initialMode, editRouteUserId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      const isOrgStud = s.company?.company_type === 'organization';
      if (isSuperAdmin && studentTab === 'pcs' && isOrgStud) return false;
      if (isSuperAdmin && studentTab === 'organization' && !isOrgStud) return false;
      if (isSuperAdmin && companyFilter && String(s.company_id) !== String(companyFilter)) return false;
      if (isSuperAdmin && !matchesOwnershipFilter(s, ownershipFilter)) return false;
      if (
        q &&
        !`${s.name} ${s.email || ''} ${s.user_code || ''} ${s.college_name || ''} ${s.degree || ''} ${s.course?.title || ''} ${s.purpose_of_joining || ''} ${getStudentCompanyLabel(s)} ${getStudentTypeLabel(s)}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, isSuperAdmin, studentTab, companyFilter, ownershipFilter, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const closeModal = () => {
    setModalOpen(false);
    setFormErrors({});
    if (initialMode !== 'list') navigate(`${basePath}/students`);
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

  const openEdit = (s) => {
    setEditingStudent(s);
    setFormErrors({});
    setForm({
      name: s.name || '',
      college_name: s.college_name || '',
      email: s.email || '',
      phone: s.phone || '',
      degree: s.degree || '',
      course_id: String(s.course_id || courses[0]?.id || ''),
      purpose_of_joining: s.purpose_of_joining || '',
      job_title: s.job_title || 'Learner',
    });
    setModalOpen(true);
  };

  const validateForm = () => {
    const errors = {};
    const name = form.name.trim();
    const collegeName = form.college_name.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();
    const degree = form.degree.trim();
    const digitsOnly = phone.replace(/\D/g, '');
    const isEditingOrgStudent = Boolean(editingStudent && editingStudent.company?.company_type === 'organization');

    if (!name) errors.name = 'Student name is required.';
    else if (name.length < 2) errors.name = 'Student name must be at least 2 characters.';

    if (!collegeName) errors.college_name = 'College name is required.';
    else if (collegeName.length < 2) errors.college_name = 'College name must be at least 2 characters.';

    if (!isEditingOrgStudent) {
      if (!email) errors.email = 'Email address is required.';
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Please enter a valid email address.';

      if (!phone) errors.phone = 'Phone number is required.';
      else if (!/^[0-9+\-\s()]+$/.test(phone) || digitsOnly.length < 10 || digitsOnly.length > 15) {
        errors.phone = 'Please enter a valid phone number (10 to 15 digits).';
      }
    }

    if (!degree) errors.degree = 'Degree is required.';
    if (!form.course_id && !editingStudent) errors.course_id = 'Course selection is required.';

    if (!['Internship', 'Project', 'Course'].includes(form.purpose_of_joining)) {
      errors.purpose_of_joining = 'Please select a valid purpose of joining.';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveStudent = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSaving(true);
    try {
      const isEditingOrgStudent = Boolean(editingStudent && editingStudent.company?.company_type === 'organization');
      const payload = {
        role: 'student',
        name: form.name.trim(),
        college_name: form.college_name.trim(),
        degree: form.degree.trim(),
        purpose_of_joining: form.purpose_of_joining,
        job_title: form.job_title,
      };
      if (form.course_id) payload.course_id = Number(form.course_id);
      if (!isEditingOrgStudent) {
        payload.email = form.email.trim();
        payload.phone = form.phone.trim();
      }
      if (isSuperAdmin && !editingStudent) {
        payload.management_type = 'super_admin_managed';
      }

      if (editingStudent) {
        const { data } = await api.put(`${baseApi}/users/${editingStudent.id}`, payload);
        toast.success(data.message);
      } else {
        const { data } = await api.post(`${baseApi}/users`, payload);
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

  const toggleStatus = async (s) => {
    const nextStatus = s.status === 'active' ? 'inactive' : 'active';
    try {
      await api.patch(`${baseApi}/users/${s.id}/status`, { status: nextStatus });
      toast.success(`Student marked ${nextStatus}.`);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleDownloadExcel = () => {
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

    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    worksheet['!cols'] = headers.map((header, colIdx) => {
      const maxLen = Math.max(
        header.length,
        ...rows.map((row) => String(row[colIdx] ?? '').length)
      );
      return { wch: Math.min(Math.max(maxLen + 3, 12), 40) };
    });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Students');

    const selectedCompany = companies.find((c) => String(c.id) === String(companyFilter));
    const scopeName = selectedCompany
      ? selectedCompany.company_name
      : (isSuperAdmin && studentTab !== 'all' ? `${studentTab}_students` : 'all_students');
    const safeScope = scopeName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'students';
    const dateStr = new Date().toISOString().slice(0, 10);

    XLSX.writeFile(workbook, `students_${safeScope}_${dateStr}.xlsx`);
    toast.success(`Downloaded ${filtered.length} student${filtered.length === 1 ? '' : 's'} as Excel.`);
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: `${basePath}/dashboard` }, { label: 'Student Management' }]}
        title="Student Management"
        subtitle="Create student accounts, track enrollments, and manage Student IDs (STD-...)."
        actions={
          <div className="flex flex-wrap gap-2">
            {!isSuperAdmin && (
              <Button variant="outline" onClick={() => setBulkOpen(true)}>
                <Upload className="h-4 w-4" /> Bulk Import CSV
              </Button>
            )}
            <Button
              variant="outline"
              onClick={handleDownloadExcel}
              disabled={filtered.length === 0}
            >
              <Download className="h-4 w-4" /> Download Excel ({filtered.length})
            </Button>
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

      {isSuperAdmin && (
        <Tabs
          activeKey={studentTab}
          onChange={(k) => { setStudentTab(k); setPage(1); }}
            items={[
              { key: 'all', label: `All Students (${students.length})` },
              { key: 'pcs', label: `PCS Students (${students.filter((s) => s.company?.company_type !== 'organization').length})` },
              { key: 'organization', label: `Organization Students (${students.filter((s) => s.company?.company_type === 'organization').length})` },
            ]}
          />
        )}

        <Card className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className={isSuperAdmin ? 'md:col-span-2' : 'md:col-span-3'}>
              <Input
                icon={Search}
                placeholder="Search student name, Student ID (STD-...), email, college, or degree..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            {isSuperAdmin && (
              <>
                <Select aria-label="All Companies" value={companyFilter} onChange={(e) => { setCompanyFilter(e.target.value); setPage(1); }}>
                  <option value="">All Companies</option>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
                </Select>
                <Select label="Ownership" value={ownershipFilter} onChange={(e) => { setOwnershipFilter(e.target.value); setPage(1); }}>
                  <option value="">All Student Types</option>
                  {/* <option value="organization">Organization Students</option> */}
                  <option value="institution">Institution Students</option>6                                                                                                                                   
                  <option value="college_management">College Management Students</option>
                  <option value="super_admin_managed">Direct Super Admin Students</option>
                </Select>
              </>
            )}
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
                    {isSuperAdmin && <th className="px-4 py-3 font-semibold">Company / Institution</th>}
                    <th className="px-4 py-3 font-semibold">College & Degree</th>
                    <th className="px-4 py-3 font-semibold">Course & Purpose</th>
                    <th className="px-4 py-3 font-semibold">Contact</th>
                    <th className="px-4 py-3 font-semibold">Batches</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1FE]">
                  {paged.map((s) => {
                    const isOrgStud = s.company?.company_type === 'organization';
                    return (
                    <tr key={s.id} className="hover:bg-[#F8FAFF]">
                      <td className="px-4 py-3">
                        <p className="font-bold text-[#11156B]">{s.name}</p>
                        <p className="font-mono text-[11px] text-[#2638A8]">{s.user_code}</p>
                        {s.email && <p className="text-[11px] text-slate-500">{s.email}</p>}
                      </td>
                      {isSuperAdmin && (
                        <td className="px-4 py-3 text-slate-700">
                          <p className="font-medium">{getStudentCompanyLabel(s) || '—'}</p>
                          {getStudentTypeLabel(s) && (s.management_type !== 'organization' || s.institution?.institution_type) && (
                            <Badge tone="blue" className="mt-0.5">{getStudentTypeLabel(s)}</Badge>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 text-slate-700">
                        <p className="font-medium text-[#171A35]">{s.college_name || '—'}</p>
                        <p className="text-[11px] text-slate-500">{s.degree || '—'}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#11156B] text-[11px]">{s.course?.title || '—'}</p>
                        {s.purpose_of_joining ? (
                          <Badge tone={s.purpose_of_joining === 'Internship' ? 'blue' : s.purpose_of_joining === 'Course' ? 'green' : 'navy'}>{s.purpose_of_joining}</Badge>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {isSuperAdmin && isOrgStud ? (
                          <span className="text-[11px] italic text-slate-400">Not Shared</span>
                        ) : (
                          s.phone || '—'
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#11156B]">{s.enrollments_count ?? 0}</td>
                      <td className="px-4 py-3"><Badge status={s.status}>{s.status}</Badge></td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link to={`${basePath}/students/${s.id}`}>
                            <Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> Details</Button>
                          </Link>
                          <Button size="sm" variant="outline" onClick={() => openEdit(s)}>
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => toggleStatus(s)}>
                            {s.status === 'active' ? 'Deactivate' : 'Activate'}
                          </Button>
                        </div>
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

        <Modal
          open={modalOpen}
          onClose={closeModal}
          title={editingStudent ? `Edit Student — ${editingStudent.name}` : 'Add New Student'}
          subtitle={
            editingStudent
              ? `Student ID: ${editingStudent.user_code}`
              : 'Creates a PCS Super Admin student, auto-generates Student ID (STD-...), and emails login credentials.'
          }
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleSaveStudent} noValidate className="space-y-3.5">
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
                label="Email Address"
                type="email"
                placeholder={editingStudent && editingStudent.company?.company_type === 'organization' ? 'Organization Private' : 'student@college.edu'}
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                error={formErrors.email}
                disabled={Boolean(editingStudent && editingStudent.company?.company_type === 'organization')}
                required={!editingStudent || editingStudent.company?.company_type !== 'organization'}
              />
              <Input
                label="Phone Number"
                type="tel"
                placeholder={editingStudent && editingStudent.company?.company_type === 'organization' ? 'Organization Private' : '+91 98400 12345'}
                value={form.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                error={formErrors.phone}
                disabled={Boolean(editingStudent && editingStudent.company?.company_type === 'organization')}
                required={!editingStudent || editingStudent.company?.company_type !== 'organization'}
              />
            <div>
              <Input
                label="Degree"
                list="student-degree-options"
                placeholder="e.g., B.E. CSE / B.Tech IT / MCA"
                value={form.degree}
                onChange={(e) => updateField('degree', e.target.value)}
                error={formErrors.degree}
                required
              />
              <datalist id="student-degree-options">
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
              <option value="">Select purpose...</option>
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
              {editingStudent ? 'Save Student Changes' : 'Create Student & Email ID'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Import Students (CSV)" subtitle="Format: Name, Email, Phone, Title (one per line)">
        <form onSubmit={handleBulkImport} className="space-y-4">
          <Textarea label="Student CSV Lines" rows={6} value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} required />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Import Students</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
