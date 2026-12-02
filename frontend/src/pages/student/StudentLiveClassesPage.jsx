import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Video } from 'lucide-react';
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

export function StudentLiveClassesPage() {
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadClasses = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get('/live-classes')
      .then((res) => setClasses(res.data.live_classes || []))
      .catch((err) => {
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  const handleJoinClass = async (cls) => {
    try {
      const { data } = await api.post(`/live-classes/${cls.id}/join`);
      window.open(data.meeting_url || cls.meeting_url, '_blank', 'noopener,noreferrer');
      toast.success('Attendance recorded. Opening session...');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadClasses} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Live Classes' }]}
        title="Live Class Schedule"
        subtitle="Join interactive Zoom or Google Meet instructor-led sessions for your enrolled batches."
      />

      {classes.length === 0 ? (
        <EmptyState
          icon={Video}
          title="No live classes scheduled yet"
          description="Upcoming virtual classes for your enrolled courses will appear here."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {classes.map((cls) => (
            <Card key={cls.id} hover className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="blue">{cls.course?.title}</Badge>
                    <Badge tone="purple">{cls.platform === 'google_meet' ? 'Google Meet' : 'Zoom'}</Badge>
                  </div>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{cls.title}</h3>
                  <p className="text-xs text-slate-500">
                    Instructor: {cls.trainer?.name} {cls.batch ? `· ${cls.batch.name}` : ''}
                  </p>
                </div>
                <Badge status={cls.status}>{cls.status}</Badge>
              </div>
              {cls.description && <p className="text-xs text-slate-600">{cls.description}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF1FE] pt-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#11156B]">
                  <Video className="h-4 w-4 text-[#4F6BED]" />
                  {formatDate(cls.scheduled_at, true)} ({cls.duration_minutes}m)
                </span>
                {cls.meeting_url && cls.status !== 'cancelled' && (
                  <Button size="sm" onClick={() => handleJoinClass(cls)}>
                    Join {cls.platform === 'google_meet' ? 'Google Meet' : 'Zoom'}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
