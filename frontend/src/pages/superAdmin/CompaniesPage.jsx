import { useEffect, useMemo, useState } from 'react';
import { Building2, CheckCircle2, Search, ShieldAlert, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function CompaniesPage() {
  const [companies, setCompanies] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadCompanies = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/super-admin/companies');
      setCompanies(data.companies || []);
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
    api
      .get('/super-admin/companies')
      .then(({ data }) => {
        if (active) setCompanies(data.companies || []);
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
    return companies.filter((c) => {
      if (status && c.status !== status) return false;
      if (q && !`${c.company_name} ${c.company_email} ${c.contact_person || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [companies, search, status]);

  const pageSize = 8;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleStatusChange = async (id, nextStatus) => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/super-admin/companies/${id}/status`, { status: nextStatus });
      toast.success(data.message);
      setConfirmAction(null);
      loadCompanies();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCompanies} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Vendor Companies' }]}
        title="Companies & Vendor Approvals"
        subtitle="Approve incoming vendor registrations and monitor tenant status across PCS LearnSphere."
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Input
              icon={Search}
              placeholder="Search company name, email, or contact person..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="pending">Pending Approval</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="rejected">Rejected</option>
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No companies found"
          description="Try adjusting your search query or status filter."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FC] text-xs font-bold uppercase tracking-wider text-slate-500">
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
                {paged.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#11156B] font-bold">
                          <Building2 className="h-5 w-5" />
                        </div>
                        <div>
                          <p className="font-bold text-[#11156B]">{c.company_name}</p>
                          <p className="text-xs text-slate-500">{c.company_email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-500">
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
                        <p className="mt-1 text-[11px] text-slate-500">Exp: {formatDate(c.subscription_expiry)}</p>
                      )}
                    </td>
                    <td className="px-5 py-4"><Badge status={c.status}>{c.status}</Badge></td>
                    <td className="px-5 py-4 text-right">
                      {c.company_type === 'owner' ? (
                        <Badge tone="navy">Platform Owner</Badge>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          {c.status !== 'active' && (
                            <Button size="sm" onClick={() => handleStatusChange(c.id, 'active')}>
                              <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                            </Button>
                          )}
                          {c.status === 'pending' && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => setConfirmAction({ company: c, nextStatus: 'rejected', label: 'Reject' })}
                            >
                              <XCircle className="h-3.5 w-3.5" /> Reject
                            </Button>
                          )}
                          {c.status === 'active' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmAction({ company: c, nextStatus: 'suspended', label: 'Suspend' })}
                            >
                              <ShieldAlert className="h-3.5 w-3.5" /> Suspend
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
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => handleStatusChange(confirmAction.company.id, confirmAction.nextStatus)}
        title={`${confirmAction?.label} Vendor Company`}
        message={`Are you sure you want to mark "${confirmAction?.company?.company_name}" as ${confirmAction?.nextStatus}?`}
        confirmLabel={confirmAction?.label}
        loading={saving}
      />
    </div>
  );
}
