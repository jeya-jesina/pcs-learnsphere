import { useEffect, useState } from 'react';
import { Building2, Calendar } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function TrainerCompaniesPage() {
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/trainer-assignments');
      setAssignments(data.assignments || []);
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
      .get('/trainer-assignments')
      .then(({ data }) => {
        if (active) setAssignments(data.assignments || []);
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

  const updateStatus = async (id, status) => {
    try {
      await api.patch(`/trainer-assignments/${id}`, { status });
      toast.success(`Assignment marked as ${status}.`);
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
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Assigned Companies' }]}
        title="Assigned Companies & Cohorts"
        subtitle="Companies where you teach students via PCS Trainer Sharing while remaining a PCS faculty member."
      />

      {assignments.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No cross-company assignments yet"
          description="Set your availability slots so PCS Super Admin can assign partner cohorts."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {assignments.map((a) => (
            <Card key={a.id} hover className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-extrabold text-[#11156B]">{a.company?.company_name}</h3>
                    <p className="text-xs text-slate-500">Your Home Org: {a.trainer_company?.company_name}</p>
                  </div>
                </div>
                <Badge status={a.status}>{a.status}</Badge>
              </div>
              <div className="rounded-xl bg-[#F8FAFF] p-3.5 text-xs space-y-1">
                <p className="font-bold text-[#171A35]">Course: {a.course?.title || a.trainer_request?.skill_area}</p>
                <p className="text-slate-500 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#4F6BED]" />
                  {formatDate(a.start_date)} – {formatDate(a.end_date)}
                </p>
                {a.schedule_notes && <p className="text-slate-500 pt-1">{a.schedule_notes}</p>}
              </div>
              {a.status !== 'completed' && (
                <Button size="sm" variant="secondary" onClick={() => updateStatus(a.id, 'completed')}>
                  Mark Cohort Completed
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
