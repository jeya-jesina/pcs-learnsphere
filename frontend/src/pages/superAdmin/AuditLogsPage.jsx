import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function AuditLogsPage() {
  const { user } = useAuth();
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint = user?.role === 'super_admin' ? '/super-admin/audit-logs' : '/organization/audit-logs';
      const { data } = await api.get(endpoint);
      setLogs(data.audit_logs || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const actionOptions = useMemo(() => extractUniqueOptions(logs, (l) => l.action), [logs]);
  const companyOptions = useMemo(
    () => extractUniqueOptions(logs, (l) => l.company?.company_name || 'Platform'),
    [logs]
  );

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (actionFilter && log.action !== actionFilter) return false;
      const compName = log.company?.company_name || 'Platform';
      if (companyFilter && compName !== companyFilter) return false;
      if (dateFilter && String(log.created_at || '').slice(0, 10) !== dateFilter) return false;
      return matchesSearch(
        [log.action, log.description, log.user?.name, log.user?.email, compName, log.ip_address],
        search
      );
    });
  }, [logs, actionFilter, companyFilter, dateFilter, search]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadLogs} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Audit Logs' }]}
        title="Security & Audit Logs"
        subtitle="Immutable trail of authentication, governance, enrollment, and compliance events."
      />

      {logs.length > 0 && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search actor, email, action, description, or IP..."
          selects={[
            {
              key: 'action',
              value: actionFilter,
              onChange: setActionFilter,
              allLabel: 'All Actions',
              options: actionOptions,
            },
            {
              key: 'company',
              value: companyFilter,
              onChange: setCompanyFilter,
              allLabel: 'All Organizations',
              options: companyOptions,
            },
          ]}
          dates={[
            {
              key: 'date',
              value: dateFilter,
              onChange: setDateFilter,
              ariaLabel: 'Filter by log date',
            },
          ]}
          resultCount={filteredLogs.length}
          totalCount={logs.length}
          onClear={() => {
            setSearch('');
            setActionFilter('');
            setCompanyFilter('');
            setDateFilter('');
          }}
        />
      )}

      {filteredLogs.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={logs.length === 0 ? 'No audit events recorded yet' : 'No matching audit events'}
          description={
            logs.length === 0
              ? 'Security and administrative events will appear here.'
              : 'Try adjusting your search or filter criteria.'
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Company</th>
                  <th className="px-4 py-3 font-semibold">Description</th>
                  <th className="px-4 py-3 font-semibold">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">{formatDate(log.created_at, true)}</td>
                    <td className="px-4 py-3"><Badge tone="blue">{log.action}</Badge></td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#11156B]">{log.user?.name || 'System'}</p>
                      <p className="text-[11px] text-slate-400">{log.user?.email || ''}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{log.company?.company_name || 'Platform'}</td>
                    <td className="px-4 py-3 text-slate-700">{log.description}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{log.ip_address || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
