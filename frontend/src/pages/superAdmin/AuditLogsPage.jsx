import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function AuditLogsPage() {
  const { user } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint = user?.role === 'super_admin' ? '/super-admin/audit-logs' : '/vendor/audit-logs';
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

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadLogs} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Audit Logs' }]}
        title="Security & Audit Logs"
        subtitle="Immutable trail of authentication, governance, enrollment, and compliance events."
      />

      {logs.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No audit events recorded yet" description="Security and administrative events will appear here." />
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
                {logs.map((log) => (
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
