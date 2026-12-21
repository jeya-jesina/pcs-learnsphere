import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Layers, Search } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { showApiErrorToast } from '../../utils/formatters';

export function StudentCoursesPage() {
  const mountedRef = useRef(true);
  const [courses, setCourses] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCourses = () => {
    setLoading(true);
    setError(null);
    api
      .get('/courses')
      .then((res) => {
        if (mountedRef.current) setCourses(res.data.courses || []);
      })
      .catch((err) => {
        if (!mountedRef.current) return;
        const msg = showApiErrorToast(err);
        setError(msg);
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });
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
        const msg = showApiErrorToast(err);
        setError(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(() => {
    const byId = new Map();
    courses.forEach((c) => {
      if (c.category?.id) byId.set(String(c.category.id), c.category);
    });
    return Array.from(byId.values());
  }, [courses]);

  const displayedCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (categoryFilter && String(c.category_id) !== String(categoryFilter)) return false;
      if (q) {
        const haystack = `${c.title || ''} ${c.module_names || ''} ${c.description || ''} ${c.category?.name || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [courses, search, categoryFilter]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCourses} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/student/dashboard' }, { label: 'My Batch Courses' }]}
        title="My Batch Courses"
        subtitle="Explore all courses and modules included in your assigned batches, track daily attendance progress, and study view-only materials."
        actions={
          <Link to="/student/batches">
            <Button variant="secondary">My Batches</Button>
          </Link>
        }
      />

      {courses.length > 0 && (
        <Card className="p-4">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="w-full md:w-56 shrink-0">
              <Select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="All Categories"
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </Select>
            </div>
            <div className="w-full md:flex-1 min-w-0">
              <Input
                icon={Search}
                placeholder="Search category, course, or modules..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search category, course, or modules..."
              />
            </div>
          </div>
        </Card>
      )}

      {displayedCourses.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={courses.length === 0 ? 'No batch courses assigned yet' : 'No courses match your filters'}
          description="Once PCS Super Admin assigns you to a batch, your assigned courses and modules will appear here."
          action={
            <Link to="/student/batches">
              <Button>View My Batches</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {displayedCourses.map((course) => {
            const displayTitle = course.module_names || course.title;
            const modulesCount = Number(course.modules_count || (course.modules?.length ?? 0) || 1);
            const lessonsCount = Number(course.lessons_count || 0);
            const durationDays = Number(course.duration_days ?? course.total_days ?? lessonsCount ?? 0);

            return (
              <Card key={course.id} hover className="overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="h-36 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white relative">
                    {course.thumbnail_url && (
                      <img
                        src={course.thumbnail_url}
                        alt={displayTitle}
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover opacity-25"
                      />
                    )}
                    <div className="relative z-10 flex items-center justify-between gap-2">
                      <Badge tone="blue">{course.category?.name || 'Course'}</Badge>
                    </div>
                    <div className="relative z-10">
                      <h3 className="font-display text-base font-extrabold line-clamp-2" title={displayTitle}>
                        {displayTitle}
                      </h3>
                    </div>
                  </div>
                  <div className="p-4 space-y-2 text-xs">
                    <p className="text-slate-600 line-clamp-2">
                      {course.description || `Includes ${displayTitle}.`}
                    </p>
                    <div className="flex items-center justify-between text-slate-500">
                      <span>
                        {modulesCount} {modulesCount === 1 ? 'Module' : 'Modules'} · {lessonsCount}{' '}
                        {lessonsCount === 1 ? 'Lesson' : 'Lessons'}
                      </span>
                      <span className="font-semibold text-[#11156B]">
                        {durationDays} {durationDays === 1 ? 'Day' : 'Days'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="border-t border-[#EDF1FE] p-3.5 flex items-center gap-2 bg-[#F8FAFF]">
                  <Link to={`/student/courses/${course.id}`} className="flex-1">
                    <Button size="sm" variant="primary" className="w-full">
                      <Layers className="h-3.5 w-3.5" />
                      Curriculum & Daily Plan
                    </Button>
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
