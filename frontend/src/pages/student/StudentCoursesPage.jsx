import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PlayCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function StudentCoursesPage() {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/courses')
      .then((res) => setCourses(res.data.courses || []))
      .catch((err) => toast.error(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#11156B]">My Enrolled Courses</h1>
          <p className="text-sm text-[#5c638a]">Access your course videos, documents, and track lesson completion.</p>
        </div>
        <Link to="/student/catalog">
          <Button variant="secondary">Browse More Courses</Button>
        </Link>
      </div>

      {courses.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <p className="text-sm text-[#5c638a]">You are not enrolled in any courses yet.</p>
          <Link to="/student/catalog"><Button>Browse Course Catalog</Button></Link>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {courses.map((c) => (
            <Card key={c.id} hover className="p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Badge tone="blue">{c.category?.name}</Badge>
                  <Badge status={c.enrollment?.status || 'active'}>{c.enrollment?.status || 'active'}</Badge>
                </div>
                <h3 className="font-display text-lg font-extrabold text-[#11156B]">{c.title}</h3>
                <p className="text-xs text-[#5c638a] line-clamp-2">{c.description}</p>
                <p className="text-xs text-[#5c638a]">
                  Instructor: <span className="font-semibold text-[#171A35]">{c.instructor?.name}</span> · {c.duration}
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <div className="flex justify-between text-xs font-bold text-[#11156B]">
                    <span>Completion</span>
                    <span>{c.enrollment?.progress_percent || 0}%</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[#E9EDFF]">
                    <div className="h-2 rounded-full bg-[#2638A8]" style={{ width: `${c.enrollment?.progress_percent || 0}%` }} />
                  </div>
                </div>
                <Link to={`/student/courses/${c.id}`} className="block">
                  <Button className="w-full">
                    <PlayCircle className="h-4 w-4" />
                    Open Course Player
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
