import { useEffect, useState } from 'react';
import { ExternalLink, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentLiveClassesPage() {
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/live-classes')
      .then((res) => setClasses(res.data.live_classes || []))
      .catch((err) => toast.error(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Live Class Schedule</h1>
        <p className="text-sm text-[#5c638a]">Join upcoming interactive sessions for your enrolled courses.</p>
      </div>

      {classes.length === 0 ? (
        <Card className="p-8 text-center text-sm text-[#5c638a]">No live classes scheduled for your courses yet.</Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {classes.map((cls) => (
            <Card key={cls.id} hover className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Badge tone="blue">{cls.course?.title}</Badge>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{cls.title}</h3>
                  <p className="text-xs text-[#5c638a]">Instructor: {cls.trainer?.name}</p>
                </div>
                <Badge status={cls.status}>{cls.status}</Badge>
              </div>
              <p className="text-xs text-[#171A35]">{cls.description}</p>
              <div className="flex items-center justify-between border-t border-[#EDF1FE] pt-3 text-xs">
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
