import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Clock, PlayCircle, Search, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function StudentCoursesPage() {
  const [courses, setCourses] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadCourses = () => {
    setLoading(true);
    setError(null);
    api
      .get('/courses')
      .then((res) => setCourses(res.data.courses || []))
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
      .get('/courses')
      .then((res) => {
        if (active) setCourses(res.data.courses || []);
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
    return courses.filter((c) => {
      const st = c.enrollment?.status || 'active';
      if (statusFilter && st !== statusFilter) return false;
      if (q && !`${c.title} ${c.instructor?.name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [courses, search, statusFilter]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCourses} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'My Courses' }]}
        title="My Enrolled Courses"
        subtitle="Resume your active learning paths, review lessons, and track completion."
        actions={
          <Link to="/student/catalog">
            <Button variant="secondary">Browse Catalog</Button>
          </Link>
        }
      />

      {courses.length > 0 && (
        <Card className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Input
                icon={Search}
                placeholder="Filter enrolled courses..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="active">In Progress</option>
              <option value="completed">Completed</option>
            </Select>
          </div>
        </Card>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={courses.length === 0 ? 'You have no enrolled courses yet' : 'No courses match your filters'}
          description="Browse the PCS LearnSphere catalog to enroll in your next course."
          action={
            <Link to="/student/catalog">
              <Button>Explore Course Catalog</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((c) => (
            <Card key={c.id} hover className="overflow-hidden flex flex-col justify-between">
              <div>
                <div className="relative h-32 bg-gradient-to-br from-[#11156B] to-[#2638A8] p-4 flex items-end justify-between text-white">
                  {c.thumbnail_url && (
                    <img
                      src={c.thumbnail_url}
                      alt={c.title}
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover opacity-35"
                    />
                  )}
                  <Badge tone="navy" className="relative z-10">{c.category?.name}</Badge>
                  <Badge status={c.enrollment?.status || 'active'} className="relative z-10">
                    {c.enrollment?.status || 'active'}
                  </Badge>
                </div>

                <div className="p-5 space-y-2.5">
                  <h3 className="font-display text-base font-extrabold text-[#11156B] line-clamp-2">{c.title}</h3>
                  <p className="text-xs text-slate-600 line-clamp-2">{c.description}</p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-[#4F6BED]" />
                      {c.instructor?.name}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#4F6BED]" />
                      {c.duration}
                    </span>
                  </div>
                </div>
              </div>

              <div className="border-t border-[#EDF1FE] p-5 space-y-3 bg-[#F8FAFF]">
                <ProgressBar value={c.enrollment?.progress_percent || 0} size="sm" />
                <div className="flex gap-2">
                  <Link to={`/student/courses/${c.id}`} className="flex-1">
                    <Button variant="outline" size="sm" className="w-full">Overview</Button>
                  </Link>
                  <Link to={`/student/courses/${c.id}?mode=learn`} className="flex-1">
                    <Button size="sm" className="w-full">
                      <PlayCircle className="h-4 w-4" />
                      Learn
                    </Button>
                  </Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
