import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Layers, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function StudentCoursesPage() {
  const [categoryGroups, setCategoryGroups] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadCourses = () => {
    setLoading(true);
    setError(null);
    api
      .get('/courses')
      .then((res) => setCategoryGroups(res.data.category_groups || []))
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
        if (active) setCategoryGroups(res.data.category_groups || []);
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

  const displayedGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const byId = new Map();

    categoryGroups.forEach((group) => {
      if (categoryFilter && String(group.id) !== String(categoryFilter)) return;
      const allCourses = group.courses || [];
      if (allCourses.length === 0) return;

      const filteredCourses = q
        ? allCourses.filter((c) => `${c.title} ${c.description} ${group.name}`.toLowerCase().includes(q))
        : allCourses;

      if (filteredCourses.length === 0) return;

      const totalDurationDays = filteredCourses.reduce(
        (sum, c) => sum + (Number(c.duration_days ?? c.total_days ?? 0) || 0),
        0
      );
      const totalLessons = filteredCourses.reduce(
        (sum, c) => sum + (Number(c.lessons_count || 0) || 0),
        0
      );
      const courseNames = filteredCourses.map((c) => c.title).filter(Boolean).join(', ');
      const bannerThumb = filteredCourses.find((c) => c.thumbnail_url)?.thumbnail_url || null;

      byId.set(group.id, {
        ...group,
        courses: filteredCourses,
        course_names: courseNames,
        total_lessons: totalLessons,
        total_duration_days: totalDurationDays,
        banner_thumb: bannerThumb,
      });
    });

    return Array.from(byId.values());
  }, [categoryGroups, search, categoryFilter]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCourses} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'My Batch Courses' }]}
        title="My Batch Courses & Curriculum"
        subtitle="Explore all courses included in your assigned batch categories, track daily attendance progress, and study view-only materials."
        actions={
          <Link to="/student/batches">
            <Button variant="secondary">My Batches</Button>
          </Link>
        }
      />

      {categoryGroups.length > 0 && (
        <Card className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Input
                icon={Search}
                placeholder="Search category or courses..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">All Categories</option>
              {categoryGroups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </Select>
          </div>
        </Card>
      )}

      {displayedGroups.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={categoryGroups.length === 0 ? 'No batch courses assigned yet' : 'No courses match your filters'}
          description="Once PCS Super Admin assigns you to a batch, all courses in that category will appear here."
          action={
            <Link to="/student/batches">
              <Button>View My Batches</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {displayedGroups.map((group) => (
            <Card key={group.id} hover className="overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-36 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white relative">
                  {group.banner_thumb && (
                    <img
                      src={group.banner_thumb}
                      alt={group.name}
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover opacity-25"
                    />
                  )}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <Badge tone="blue">{group.name}</Badge>
                  </div>
                  <div className="relative z-10">
                    <h3 className="font-display text-base font-extrabold line-clamp-2" title={group.course_names}>
                      {group.course_names}
                    </h3>
                  </div>
                </div>
                <div className="p-4 space-y-2 text-xs">
                  <p className="text-slate-600 line-clamp-2">
                    {group.description || `Includes ${group.course_names}.`}
                  </p>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>
                      {group.courses.length} {group.courses.length === 1 ? 'Course' : 'Courses'} · {group.total_lessons}{' '}
                      {group.total_lessons === 1 ? 'Lesson' : 'Lessons'}
                    </span>
                    <span className="font-semibold text-[#11156B]">
                      {group.total_duration_days} {group.total_duration_days === 1 ? 'Day' : 'Days'}
                    </span>
                  </div>
                </div>
              </div>
              <div className="border-t border-[#EDF1FE] p-3.5 flex items-center gap-2 bg-[#F8FAFF]">
                <Link to={`/student/categories/${group.id}`} className="flex-1">
                  <Button size="sm" variant="primary" className="w-full">
                    <Layers className="h-3.5 w-3.5" />
                    Curriculum & Daily Plan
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
