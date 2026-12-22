import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Upload, UserPlus, Users } from 'lucide-react';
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
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function OrganizationUsersPage() {
  const [users, setUsers] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCsv, setBulkCsv] = useState('student,Priya Nair,priya@company.com,9840012345,Software Engineer,');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    role: 'student',
    name: '',
    email: '',
    phone: '',
    job_title: '',
    expertise: '',
    password: '',
  });

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/organization/users');
      setUsers(data.users || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && u.role?.name !== roleFilter) return false;
      if (q && !`${u.name} ${u.email} ${u.user_code || ''} ${u.job_title || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, roleFilter, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form };
      if (!payload.password) delete payload.password;
      const { data } = await api.post('/organization/users', payload);
      toast.success(data.message);
      setModalOpen(false);
      setForm({ role: 'student', name: '', email: '', phone: '', job_title: '', expertise: '', password: '' });
      loadUsers();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleBulkImport = async (e) => {
    e.preventDefault();
    const lines = bulkCsv.split('\n').map((l) => l.trim()).filter(Boolean);
    const members = lines.map((line) => {
      const [role, name, email, phone, job_title, expertise] = line.split(',').map((s) => (s || '').trim());
      return { role: role || 'student', name, email, phone, job_title, expertise };
    }).filter((m) => m.name && m.email);

    if (members.length === 0) {
      toast.error('Please enter at least one valid CSV row.');
      return;
    }

    setSaving(true);
    try {
      const { data } = await api.post('/organization/users/bulk-import', { members });
      toast.success(data.message);
      setBulkOpen(false);
      loadUsers();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (u) => {
    const next = u.status === 'active' ? 'inactive' : 'active';
    try {
      await api.patch(`/organization/users/${u.id}/status`, { status: next });
      toast.success(`Member marked ${next}.`);
      loadUsers();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadUsers} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/organization/dashboard' }, { label: 'Trainers & Students' }]}
        title="Organization Trainers & Students"
        subtitle="Create organization faculty and learners (students choose their courses independently via catalog)."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setBulkOpen(true)}>
              <Upload className="h-4 w-4" />
              Bulk CSV Import
            </Button>
            <Button onClick={() => setModalOpen(true)}>
              <UserPlus className="h-4 w-4" />
              Add Member
            </Button>
          </div>
        }
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Input
              icon={Search}
              placeholder="Search member name, ID, email, or job title..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <Select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}>
            <option value="">All Members</option>
            <option value="trainer">Trainers</option>
            <option value="student">Students</option>
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={Users} title="No members found" description="Add organization trainers and students using the Add Member button." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FC] text-xs font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Member</th>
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
                      <p className="text-xs text-slate-500">{u.user_code ? `${u.user_code} · ` : ''}{u.email}</p>
                    </td>
                    <td className="px-5 py-3.5"><Badge tone="blue">{u.role?.display_name}</Badge></td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">{u.expertise || u.job_title || '—'}</td>
                    <td className="px-5 py-3.5"><Badge status={u.status}>{u.status}</Badge></td>
                    <td className="px-5 py-3.5 text-right">
                      {u.role?.name !== 'organization' && (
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Organization Member" subtitle="Generates User ID and emails temporary login credentials.">
        <form onSubmit={handleCreate} className="space-y-3.5">
          <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} required>
            <option value="student">Organization Student</option>
            <option value="trainer">Organization Trainer</option>
          </Select>
          <Input label="Full Name" placeholder="Enter full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Input label="Email Address" type="email" placeholder="Enter email address" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Job Title" placeholder="Enter job title" value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
            <Input label="Expertise (if trainer)" placeholder="e.g. Python, React, Cloud" value={form.expertise} onChange={(e) => setForm({ ...form, expertise: e.target.value })} />
          </div>
          <Input label="Temporary Password (Optional — auto-generated if blank)" type="password" placeholder="Enter temporary password (min 8 chars)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}><Plus className="h-4 w-4" />Create & Email</Button>
          </div>
        </form>
      </Modal>

      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Import Members (CSV)" subtitle="Format: role,name,email,phone (10 digits),job_title,expertise">
        <form onSubmit={handleBulkImport} className="space-y-3.5">
          <Textarea label="CSV Rows" rows={6} placeholder="student,Priya Nair,priya@company.com,9840012345,Software Engineer," value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} className="font-mono text-xs" required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Import Members</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
