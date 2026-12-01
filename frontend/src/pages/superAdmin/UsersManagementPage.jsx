import { useEffect, useState } from 'react';
import { Plus, Search, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function UsersManagementPage() {
  const [users, setUsers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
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
    try {
      const [uRes, cRes] = await Promise.all([
        api.get('/super-admin/users', {
          params: {
            role: roleFilter || undefined,
            company_id: companyFilter || undefined,
            search: search || undefined,
          },
        }),
        api.get('/super-admin/companies'),
      ]);
      setUsers(uRes.data.users || []);
      setCompanies(cRes.data.companies || []);
      if (!form.company_id && cRes.data.companies?.length) {
        setForm((p) => ({ ...p, company_id: String(cRes.data.companies[0].id) }));
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [roleFilter, companyFilter]);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Users & Faculty Directory</h1>
          <p className="text-sm text-[#5c638a]">Manage PCS trainers, students, and vendor administrators across tenants.</p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <UserPlus className="h-4 w-4" />
          Add User / Trainer
        </Button>
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2 flex gap-2">
            <div className="flex-1">
              <Input icon={Search} placeholder="Search name or email..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Button onClick={loadData}>Search</Button>
          </div>
          <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="">All Roles</option>
            <option value="super_admin">Super Admin</option>
            <option value="vendor">Vendor Admin</option>
            <option value="trainer">Trainer</option>
            <option value="student">Student</option>
          </Select>
          <Select value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)}>
            <option value="">All Companies</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>{c.company_name}</option>
            ))}
          </Select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F7FF] text-xs font-bold uppercase text-[#5c638a]">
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
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#F5F7FF]/50">
                  <td className="px-5 py-3.5">
                    <p className="font-bold text-[#11156B]">{u.name}</p>
                    <p className="text-xs text-[#5c638a]">{u.email}</p>
                  </td>
                  <td className="px-5 py-3.5 text-xs font-semibold text-[#171A35]">{u.company?.company_name}</td>
                  <td className="px-5 py-3.5">
                    <Badge tone="blue">{u.role?.display_name}</Badge>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-[#5c638a]">
                    <p>{u.job_title || '—'}</p>
                    {u.expertise && <p className="text-[#2638A8]">{u.expertise}</p>}
                  </td>
                  <td className="px-5 py-3.5">
                    <Badge status={u.status}>{u.status}</Badge>
                  </td>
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
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Company User">
        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Select label="Company" value={form.company_id} onChange={(e) => setForm({ ...form, company_id: e.target.value })} required>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.company_name}</option>
              ))}
            </Select>
            <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="trainer">Trainer</option>
              <option value="student">Student</option>
              <option value="vendor">Vendor Admin</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Full Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Input label="Company Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Job Title" value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
            <Input label="Expertise (for trainers)" value={form.expertise} onChange={(e) => setForm({ ...form, expertise: e.target.value })} />
          </div>
          <Input label="Temporary Password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}><Plus className="h-4 w-4" />Create User</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
