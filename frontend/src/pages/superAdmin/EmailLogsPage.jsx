import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mail, RefreshCw, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function EmailLogsPage() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseEndpoint = isSuperAdmin ? '/super-admin/email-logs' : '/organization/email-logs';

  const [logs, setLogs] = useState([]);
  const [diagnostics, setDiagnostics] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [resendingId, setResendingId] = useState(null);

  const loadLogs = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get(baseEndpoint, {
        params: statusFilter ? { status: statusFilter } : {},
        ...(forceRefresh ? { cache: false } : {}),
      });
      setLogs(data.email_logs || []);
      setDiagnostics(data.diagnostics || null);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseEndpoint, statusFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (statusFilter && l.status !== statusFilter) return false;
      if (q && !`${l.recipient_email} ${l.recipient_name || ''} ${l.subject} ${l.event_type}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, statusFilter, search]);

  const pageSize = 12;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleResend = async (logId) => {
    setResendingId(logId);
    try {
      const { data } = await api.post(`${baseEndpoint}/${logId}/resend`);
      toast.success(data.message);
      loadLogs();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
      loadLogs();
    } finally {
      setResendingId(null);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadLogs} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: isSuperAdmin ? '/super-admin/dashboard' : '/organization/dashboard' }, { label: 'Email Delivery Logs' }]}
        title="Email Delivery & SMTP Diagnostics"
        subtitle="Inspect verified email delivery outcomes across credential creation, allocations, class reminders, and certificates."
        actions={
          <Button variant="outline" onClick={() => loadLogs(true)}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      {diagnostics && (
        <Card className={`p-4 ${diagnostics.smtp_ready ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-200 bg-amber-50'}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              {diagnostics.smtp_ready ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
              )}
              <div className="text-xs">
                <p className="font-bold text-[#11156B]">
                  Mail Transport: {diagnostics.mailer?.toUpperCase()} · Host: {diagnostics.host}:{diagnostics.port} · From: {diagnostics.from_address}
                </p>
                {diagnostics.warning ? (
                  <p className="mt-1 text-amber-900">{diagnostics.warning}</p>
                ) : (
                  <p className="mt-1 text-emerald-800">SMTP transport is configured for synchronous verified delivery.</p>
                )}
              </div>
            </div>
            <Badge tone={diagnostics.smtp_ready ? 'green' : 'amber'}>
              {diagnostics.smtp_ready ? 'SMTP Configured' : 'SMTP Needs Setup'}
            </Badge>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Input
              icon={Search}
              placeholder="Search recipient email, subject, or event type..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="">All Delivery Statuses</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
            <option value="logged_only">Logged Only (SMTP Unconfigured)</option>
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={Mail} title="No email logs found" description="Email delivery history will appear here whenever emails are triggered." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Recipient</th>
                  <th className="px-4 py-3 font-semibold">Event & Subject</th>
                  <th className="px-4 py-3 font-semibold">Status & Attempts</th>
                  <th className="px-4 py-3 font-semibold">Error / Diagnostics</th>
                  <th className="px-4 py-3 font-semibold">Time</th>
                  <th className="px-4 py-3 font-semibold text-right">Retry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#11156B]">{log.recipient_name || 'Recipient'}</p>
                      <p className="text-[11px] text-slate-500">{log.recipient_email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#171A35]">{log.subject}</p>
                      <p className="text-[11px] text-[#2638A8] uppercase">{log.event_type?.replace(/_/g, ' ')}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge status={log.status === 'sent' ? 'active' : 'rejected'}>
                        {log.status?.replace(/_/g, ' ')}
                      </Badge>
                      <p className="mt-1 text-[11px] text-slate-500">Attempts: {log.attempts}</p>
                    </td>
                    <td className="px-4 py-3 max-w-xs text-[11px] text-rose-700">
                      {log.error_message || <span className="text-emerald-700">Delivered via {log.mailer}</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(log.last_attempt_at || log.created_at, true)}</td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant={log.status === 'sent' ? 'outline' : 'secondary'}
                        loading={resendingId === log.id}
                        onClick={() => handleResend(log.id)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Resend
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}
    </div>
  );
}
