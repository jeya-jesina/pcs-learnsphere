import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Search, ShieldAlert, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function CompaniesPage() {
  const [companies, setCompanies] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);

  const loadCompanies = async () => {
    try {
      const { data } = await api.get('/super-admin/companies', { params: { search, status } });
      setCompanies(data.companies || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCompanies();
  }, [status]);

  const handleStatusChange = async (id, nextStatus) => {
    try {
      const { data } = await api.patch(`/super-admin/companies/${id}/status`, { status: nextStatus });
      toast.success(data.message);
      loadCompanies();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#11156B]">
            Companies & Vendor Approvals
          </h1>
          <p className="text-sm text-[#5c638a]">
            Approve incoming vendor registrations and monitor tenant status across PCS LearnSphere.
          </p>
        </div>
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 flex gap-2">
            <div className="flex-1">
              <Input
                icon={Search}
                placeholder="Search company name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button onClick={loadCompanies}>Filter</Button>
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="pending">Pending Approval</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="rejected">Rejected</option>
          </Select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F7FF] text-xs font-bold uppercase tracking-wider text-[#5c638a]">
              <tr>
                <th className="px-5 py-3.5">Organization</th>
                <th className="px-5 py-3.5">Contact</th>
                <th className="px-5 py-3.5">Metrics</th>
                <th className="px-5 py-3.5">Subscription</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {companies.map((c) => (
                <tr key={c.id} className="hover:bg-[#F5F7FF]/50">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E9EDFF] text-[#11156B] font-bold">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-bold text-[#11156B]">{c.company_name}</p>
                        <p className="text-xs text-[#5c638a]">{c.company_email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4 text-xs text-[#5c638a]">
                    <p className="font-semibold text-[#171A35]">{c.contact_person || '—'}</p>
                    <p>{c.phone || '—'}</p>
                  </td>
                  <td className="px-5 py-4 text-xs text-[#171A35]">
                    <span className="font-semibold">{c.trainers_count}</span> Trainers ·{' '}
                    <span className="font-semibold">{c.students_count}</span> Students ·{' '}
                    <span className="font-semibold">{c.courses_count}</span> Courses
                  </td>
                  <td className="px-5 py-4">
                    <Badge status={c.subscription_status}>{c.subscription_status}</Badge>
                    {c.subscription_expiry && (
                      <p className="mt-1 text-[11px] text-[#5c638a]">Exp: {formatDate(c.subscription_expiry)}</p>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <Badge status={c.status}>{c.status}</Badge>
                  </td>
                  <td className="px-5 py-4 text-right">
                    {c.company_type === 'owner' ? (
                      <Badge tone="navy">Platform Owner</Badge>
                    ) : (
                      <div className="inline-flex items-center gap-1.5">
                        {c.status !== 'active' && (
                          <Button size="sm" onClick={() => handleStatusChange(c.id, 'active')}>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                        )}
                        {c.status === 'pending' && (
                          <Button size="sm" variant="danger" onClick={() => handleStatusChange(c.id, 'rejected')}>
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                        )}
                        {c.status === 'active' && (
                          <Button size="sm" variant="outline" onClick={() => handleStatusChange(c.id, 'suspended')}>
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Suspend
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
