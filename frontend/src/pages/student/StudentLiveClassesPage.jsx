import { useEffect, useState } from 'react';
import { ExternalLink, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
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

  const loadClasses = () => {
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
  };

  useEffect(() => {
    let active = true;
    api
      .get('/live-classes')
      .then((res) => {
        if (active) setClasses(res.data.live_classes || []);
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

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadClasses} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Live Classes' }]}
        title="Live Class Schedule"
        subtitle="Join interactive instructor-led sessions for your enrolled courses."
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
                  <Badge tone="blue">{cls.course?.title}</Badge>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{cls.title}</h3>
                  <p className="text-xs text-slate-500">Instructor: {cls.trainer?.name}</p>
                </div>
                <Badge status={cls.status}>{cls.status}</Badge>
              </div>
              <p className="text-xs text-slate-600">{cls.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF1FE] pt-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#11156B]">
                  <Video className="h-4 w-4 text-[#4F6BED]" />
                  {formatDate(cls.scheduled_at, true)} ({cls.duration_minutes}m)
                </span>
                {cls.meeting_url && (
                  <a
                    href={cls.meeting_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2638A8] px-3 py-1.5 font-semibold text-white hover:bg-[#11156B]"
                  >
                    Join Class <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
