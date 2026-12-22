import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, UserPlus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function UsersManagementPage() {
  const [users, setUsers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    company_id: '',
    role: 'trainer',
    name: '',
    email: '',
    phone: '',
    job_title: '',
    expertise: '',
    password: 'Password@123',
  });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, cRes] = await Promise.all([
        api.get('/super-admin/users'),
        api.get('/super-admin/companies'),
      ]);
      setUsers(uRes.data.users || []);
      const compList = cRes.data.companies || [];
      setCompanies(compList);
      setForm((p) => (!p.company_id && compList.length ? { ...p, company_id: String(compList[0].id) } : p));
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/super-admin/users'), api.get('/super-admin/companies')])
      .then(([uRes, cRes]) => {
        if (!active) return;
        setUsers(uRes.data.users || []);
        const compList = cRes.data.companies || [];
        setCompanies(compList);
        setForm((p) => (!p.company_id && compList.length ? { ...p, company_id: String(compList[0].id) } : p));
      })
      .catch((err) => {
        if (!active) return;
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && u.role?.name !== roleFilter) return false;
      if (companyFilter && String(u.company_id) !== String(companyFilter)) return false;
      if (q && !`${u.name} ${u.email} ${u.company?.company_name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, roleFilter, companyFilter, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/super-admin/users', {
        ...form,
        company_id: Number(form.company_id),
      });
      toast.success('User created successfully.');
      setModalOpen(false);
      setForm((p) => ({ ...p, name: '', email: '', phone: '', job_title: '', expertise: '' }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (u) => {
    const next = u.status === 'active' ? 'inactive' : 'active';
    try {
      await api.patch(`/super-admin/users/${u.id}/status`, { status: next });
      toast.success(`User marked ${next}.`);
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
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Users & Faculty' }]}
        title="Users & Faculty Directory"
        subtitle="Manage PCS trainers, students, and organization administrators across tenants."
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <UserPlus className="h-4 w-4" />
            Add User / Trainer
          </Button>
        }
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <Input
              icon={Search}
              placeholder="Search name, email, or company..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}>
            <option value="">All Roles</option>
            <option value="super_admin">Super Admin</option>
            <option value="organization">Organization Admin</option>
            <option value="trainer">Trainer</option>
            <option value="student">Student</option>
          </Select>
          <Select value={companyFilter} onChange={(e) => { setCompanyFilter(e.target.value); setPage(1); }}>
            <option value="">All Companies</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No users match your filters"
          description="Try clearing filters or click Add User / Trainer to invite someone."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FC] text-xs font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">User</th>
                  <th className="px-5 py-3.5">Company</th>
                  <th className="px-5 py-3.5">Role</th>
                  <th className="px-5 py-3.5">Title / Expertise</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((u) => (
                  <tr key={u.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-5 py-3.5">
                      <p className="font-bold text-[#11156B]">{u.name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-[#171A35]">{u.company?.company_name}</td>
                    <td className="px-5 py-3.5"><Badge tone="blue">{u.role?.display_name}</Badge></td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      <p>{u.job_title || '—'}</p>
                      {u.expertise && <p className="text-[#2638A8]">{u.expertise}</p>}
                    </td>
                    <td className="px-5 py-3.5"><Badge status={u.status}>{u.status}</Badge></td>
                    <td className="px-5 py-3.5 text-right">
                      {u.role?.name !== 'super_admin' && (
                        <Button size="sm" variant="outline" onClick={() => toggleStatus(u)}>
                          {u.status === 'active' ? 'Deactivate' : 'Activate'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Company User">
        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Select label="Company" value={form.company_id} onChange={(e) => setForm({ ...form, company_id: e.target.value })} required>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
            </Select>
            <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} required>
              <option value="trainer">Trainer</option>
              <option value="student">Student</option>
              <option value="organization">Organization Admin</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Full Name" placeholder="Enter full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Input label="Company Email" type="email" placeholder="Enter email address" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Job Title" placeholder="Enter job title" value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
            <Input label="Expertise (for trainers)" placeholder="e.g. Python, React, Cloud" value={form.expertise} onChange={(e) => setForm({ ...form, expertise: e.target.value })} />
          </div>
          <Input label="Temporary Password" type="password" placeholder="Enter temporary password (min 8 chars)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}><Plus className="h-4 w-4" />Create User</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
