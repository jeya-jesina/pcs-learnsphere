import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Edit3, Eye, MailWarning, Plus, RefreshCw, Search, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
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
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function TrainersManagementPage({ initialMode = 'list' }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { userId: editRouteUserId } = useParams();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/vendor';
  const basePath = isSuperAdmin ? '/super-admin' : '/vendor';

  const [trainers, setTrainers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [courses, setCourses] = useState([]);
  const [companyFilter, setCompanyFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(initialMode === 'create' || initialMode === 'edit');
  const [editingTrainer, setEditingTrainer] = useState(null);
  const [emailAlert, setEmailAlert] = useState(null);
  const [resending, setResending] = useState(false);
  const [saving, setSaving] = useState(false);

  const emptyForm = {
    company_id: '',
    name: '',
    email: '',
    phone: '',
    job_title: 'Technical Trainer',
    expertise: '',
    availability_notes: 'Sat - Sun · 10:00 AM - 1:00 PM IST',
    status: 'active',
    eligible_course_ids: [],
    password: '',
  };
  const [form, setForm] = useState(emptyForm);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const reqs = [
        api.get(`${baseApi}/users`, { params: { role: 'trainer' } }),
        api.get('/courses', { params: isSuperAdmin ? {} : { catalog: 1 } }),
      ];
      if (isSuperAdmin) reqs.push(api.get('/super-admin/companies'));
      const res = await Promise.all(reqs);
      const list = (res[0].data.users || []).filter((u) => u.role?.name === 'trainer');
      setTrainers(list);
      setCourses(res[1].data.courses || []);
      const compList = isSuperAdmin && res[2] ? (res[2].data.companies || []) : [];
      setCompanies(compList);
      setForm((p) => (!p.company_id && compList.length ? { ...p, company_id: String(compList[0].id) } : p));

      if (initialMode === 'edit' && editRouteUserId) {
        const target = list.find((t) => String(t.id) === String(editRouteUserId));
        if (target) {
          setEditingTrainer(target);
          setForm({
            company_id: String(target.company_id || ''),
            name: target.name || '',
            email: target.email || '',
            phone: target.phone || '',
            job_title: target.job_title || 'Technical Trainer',
            expertise: target.expertise || '',
            availability_notes: target.availability_notes || '',
            status: target.status || 'active',
            eligible_course_ids: (target.taught_courses || []).map((c) => String(c.id)),
            password: '',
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
    return trainers.filter((t) => {
      if (isSuperAdmin && companyFilter && String(t.company_id) !== String(companyFilter)) return false;
      if (q && !`${t.name} ${t.email} ${t.user_code || ''} ${t.expertise || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [trainers, isSuperAdmin, companyFilter, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const openCreate = () => {
    setEditingTrainer(null);
    setForm({ ...emptyForm, company_id: companies[0]?.id ? String(companies[0].id) : '' });
    setModalOpen(true);
  };

  const openEdit = (t) => {
    setEditingTrainer(t);
    setForm({
      company_id: String(t.company_id || ''),
      name: t.name || '',
      email: t.email || '',
      phone: t.phone || '',
      job_title: t.job_title || 'Technical Trainer',
      expertise: t.expertise || '',
      availability_notes: t.availability_notes || '',
      status: t.status || 'active',
      eligible_course_ids: (t.taught_courses || []).map((c) => String(c.id)),
      password: '',
    });
    setModalOpen(true);
  };

  const toggleCourse = (cid) => {
    const idStr = String(cid);
    setForm((p) => ({
      ...p,
      eligible_course_ids: p.eligible_course_ids.includes(idStr)
        ? p.eligible_course_ids.filter((id) => id !== idStr)
        : [...p.eligible_course_ids, idStr],
    }));
  };

  const handleSaveTrainer = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        role: 'trainer',
        name: form.name,
        email: form.email,
        phone: form.phone,
        job_title: form.job_title,
        expertise: form.expertise,
        availability_notes: form.availability_notes,
        status: form.status,
        eligible_course_ids: form.eligible_course_ids.map(Number),
      };
      if (isSuperAdmin && form.company_id) payload.company_id = Number(form.company_id);
      if (!editingTrainer && form.password) payload.password = form.password;

      if (editingTrainer) {
        const { data } = await api.put(`${baseApi}/users/${editingTrainer.id}`, payload);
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

      setModalOpen(false);
      if (initialMode !== 'list') navigate(`${basePath}/trainers`);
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

  const toggleStatus = async (t) => {
    const nextStatus = t.status === 'active' ? 'inactive' : 'active';
    try {
      await api.patch(`${baseApi}/users/${t.id}/status`, { status: nextStatus });
      toast.success(`Trainer marked ${nextStatus}.`);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: `${basePath}/dashboard` }, { label: 'Trainer Management' }]}
        title="Trainer Management"
        subtitle="Manage qualified trainers, course eligibility mappings, availability, and trainer portal IDs."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add Trainer
          </Button>
        }
      />

      {emailAlert && (
        <Card className="p-4 border-amber-300 bg-amber-50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <MailWarning className="h-5 w-5 text-amber-700 shrink-0" />
              <div>
                <p className="font-bold">
                  Trainer {emailAlert.name} ({emailAlert.userCode}) saved, but credential email to {emailAlert.email} did not deliver via SMTP.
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

      <Card className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className={isSuperAdmin ? 'md:col-span-2' : 'md:col-span-3'}>
            <Input
              icon={Search}
              placeholder="Search trainer name, Trainer ID (TRN-...), email, or skills..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          {isSuperAdmin && (
            <Select value={companyFilter} onChange={(e) => { setCompanyFilter(e.target.value); setPage(1); }}>
              <option value="">All Companies</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
            </Select>
          )}
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={UserCheck} title="No trainers found" description="Add your first trainer and assign eligible courses." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Trainer & ID</th>
                  {isSuperAdmin && <th className="px-4 py-3 font-semibold">Company</th>}
                  <th className="px-4 py-3 font-semibold">Skills & Expertise</th>
                  <th className="px-4 py-3 font-semibold">Eligible Courses</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((t) => (
                  <tr key={t.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#11156B]">{t.name}</p>
                      <p className="font-mono text-[11px] text-[#2638A8]">{t.user_code}</p>
                      <p className="text-[11px] text-slate-500">{t.email} {t.phone ? `· ${t.phone}` : ''}</p>
                    </td>
                    {isSuperAdmin && <td className="px-4 py-3 text-slate-700">{t.company?.company_name}</td>}
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#171A35]">{t.expertise || 'General Faculty'}</p>
                      <p className="text-[11px] text-slate-500">{t.availability_notes || 'Flexible schedule'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(t.taught_courses || []).length === 0 ? (
                          <span className="text-slate-400">None mapped</span>
                        ) : (
                          t.taught_courses.map((c) => <Badge key={c.id} tone="blue">{c.title}</Badge>)
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3"><Badge status={t.status}>{t.status}</Badge></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link to={`${basePath}/trainers/${t.id}`}>
                          <Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> Details</Button>
                        </Link>
                        <Button size="sm" variant="outline" onClick={() => openEdit(t)}>
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => toggleStatus(t)}>
                          {t.status === 'active' ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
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
        onClose={() => { setModalOpen(false); if (initialMode !== 'list') navigate(`${basePath}/trainers`); }}
        title={editingTrainer ? `Edit Trainer — ${editingTrainer.name}` : 'Add New Trainer'}
        subtitle={editingTrainer ? `Trainer ID: ${editingTrainer.user_code}` : 'Auto-generates Trainer ID (TRN-...) and emails temporary login credentials.'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveTrainer} className="space-y-3.5">
          {isSuperAdmin && (
            <Select label="Company / Vendor" value={form.company_id} onChange={(e) => setForm({ ...form, company_id: e.target.value })} required>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.company_name} ({c.vendor_code})</option>)}
            </Select>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Full Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Input label="Email Address" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <Input label="Job Title" value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
            <Input label="Skills & Expertise" placeholder="Python, React, Cloud" value={form.expertise} onChange={(e) => setForm({ ...form, expertise: e.target.value })} />
            <Select label="Account Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </div>
          <Textarea label="Availability" rows={2} value={form.availability_notes} onChange={(e) => setForm({ ...form, availability_notes: e.target.value })} />
          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1.5">Eligible Courses (Trainer Mapping)</label>
            <div className="max-h-36 overflow-y-auto rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {courses.length === 0 ? (
                <p className="text-xs text-slate-500">No courses available yet.</p>
              ) : (
                courses.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-xs text-[#171A35] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.eligible_course_ids.includes(String(c.id))}
                      onChange={() => toggleCourse(c.id)}
                    />
                    <span className="truncate">{c.title}</span>
                  </label>
                ))
              )}
            </div>
          </div>
          {!editingTrainer && (
            <Input
              label="Temporary Password (Optional — auto-generated if empty)"
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>
              {editingTrainer ? 'Save Trainer Changes' : 'Create Trainer & Email ID'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
