import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Clock, CreditCard, PlayCircle, Search, ShieldCheck, SlidersHorizontal, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatCurrency, getApiErrorMessage } from '../../utils/formatters';

export function StudentCatalogPage() {
  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [checkoutOrder, setCheckoutOrder] = useState(null);
  const [processing, setProcessing] = useState(false);

  const loadCatalog = async () => {
    setLoading(true);
    setError(null);
    try {
      const [crsRes, catRes] = await Promise.all([
        api.get('/courses', { params: { catalog: 1 } }),
        api.get('/categories'),
      ]);
      setCourses(crsRes.data.courses || []);
      setCategories(catRes.data.categories || []);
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
    Promise.all([api.get('/courses', { params: { catalog: 1 } }), api.get('/categories')])
      .then(([crsRes, catRes]) => {
        if (!active) return;
        setCourses(crsRes.data.courses || []);
        setCategories(catRes.data.categories || []);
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

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = courses.filter((c) => {
      if (categoryId && String(c.category_id) !== String(categoryId)) return false;
      if (levelFilter && c.skill_level !== levelFilter) return false;
      if (q) {
        const hay = `${c.title} ${c.description} ${c.instructor?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return Number(a.price) - Number(b.price);
      if (sortBy === 'price_desc') return Number(b.price) - Number(a.price);
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      return new Date(b.created_at) - new Date(a.created_at);
    });
  }, [courses, search, categoryId, levelFilter, sortBy]);

  const startEnrollment = async (course) => {
    setProcessing(true);
    try {
      if (Number(course.price) <= 0) {
        await api.post(`/courses/${course.id}/enroll`);
        toast.success(`Enrolled in ${course.title}!`);
        loadCatalog();
      } else {
        const { data } = await api.post('/payments/course-order', { course_id: course.id });
        setCheckoutOrder(data.order);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const confirmPayment = async () => {
    if (!checkoutOrder) return;
    setProcessing(true);
    try {
      await api.post('/payments/course-verify', { payment_id: checkoutOrder.payment_id });
      toast.success('Payment complete! Course unlocked.');
      setCheckoutOrder(null);
      loadCatalog();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCatalog} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Course Catalog' }]}
        title="Course Catalog"
        subtitle="Discover instructor-led & self-paced programs across your organization and PCS."
      />

      {/* Search, Filter & Sort Toolbar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-5">
            <Input
              icon={Search}
              placeholder="Search by course title, topic, or instructor..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search courses"
            />
          </div>
          <div className="lg:col-span-3">
            <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Filter by category">
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} aria-label="Filter by level">
              <option value="">All Levels</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort courses">
              <option value="newest">Newest First</option>
              <option value="title">Title (A–Z)</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </Select>
          </div>
        </div>
        {(search || categoryId || levelFilter) && (
          <div className="mt-3 flex items-center justify-between border-t border-[#EDF1FE] pt-2.5 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#2638A8]" />
              Showing {filteredCourses.length} of {courses.length} courses
            </span>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategoryId('');
                setLevelFilter('');
              }}
              className="font-semibold text-[#2638A8] hover:underline cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        )}
      </Card>

      {filteredCourses.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No matching courses found"
          description="Try clearing your search term or selecting a different category or skill level."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredCourses.map((course) => (
            <Card key={course.id} hover className="overflow-hidden flex flex-col justify-between">
              <div>
                <div className="relative h-40 w-full bg-gradient-to-br from-[#11156B] to-[#2638A8] p-4 flex flex-col justify-between text-white overflow-hidden">
                  {course.thumbnail_url && (
                    <img
                      src={course.thumbnail_url}
                      alt={course.title}
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover opacity-35"
                    />
                  )}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <Badge tone="navy">{course.category?.name || 'Course'}</Badge>
                    <Badge status={course.is_enrolled ? 'active' : 'blue'}>
                      {course.is_enrolled ? 'Enrolled' : course.skill_level}
                    </Badge>
                  </div>
                  <div className="relative z-10 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E9EDFF]">{course.company?.company_name}</span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-extrabold text-[#11156B] shadow-xs">
                      {Number(course.price) > 0 ? formatCurrency(course.price) : 'Free'}
                    </span>
                  </div>
                </div>

                <div className="p-5 space-y-3">
                  <h3 className="font-display text-base font-extrabold text-[#11156B] line-clamp-2">
                    {course.title}
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{course.description}</p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-[#4F6BED]" />
                      {course.instructor?.name}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#4F6BED]" />
                      {course.duration}
                    </span>
                    <span className="capitalize font-medium text-[#2638A8]">{course.skill_level}</span>
                  </div>
                  {course.is_enrolled && course.enrollment && (
                    <div className="pt-1">
                      <ProgressBar value={course.enrollment.progress_percent} size="sm" />
                    </div>
                  )}
                </div>
              </div>

              <div className="border-t border-[#EDF1FE] p-4 flex items-center gap-2.5 bg-[#F8FAFF]">
                <Link to={`/student/courses/${course.id}`} className="flex-1">
                  <Button variant="outline" size="sm" className="w-full">
                    Course Details
                  </Button>
                </Link>
                {course.is_enrolled ? (
                  <Link to={`/student/courses/${course.id}?mode=learn`} className="flex-1">
                    <Button size="sm" className="w-full">
                      <PlayCircle className="h-3.5 w-3.5" />
                      Continue
                    </Button>
                  </Link>
                ) : (
                  <Button size="sm" className="flex-1" onClick={() => startEnrollment(course)} loading={processing}>
                    <CreditCard className="h-3.5 w-3.5" />
                    {Number(course.price) > 0 ? 'Enroll Now' : 'Enroll Free'}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={Boolean(checkoutOrder)} onClose={() => setCheckoutOrder(null)} title="Course Payment (Razorpay Test Mode)">
        {checkoutOrder && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F6F8FC] p-4 border border-[#E2E7FB]">
              <p className="text-xs font-semibold text-[#4F6BED]">Order {checkoutOrder.gateway_order_id}</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{checkoutOrder.course_title}</p>
              <p className="mt-1 text-base font-bold text-[#2638A8]">{formatCurrency(checkoutOrder.amount)}</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Safe test checkout. Ref: {checkoutOrder.transaction_reference}</span>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCheckoutOrder(null)}>Cancel</Button>
              <Button onClick={confirmPayment} loading={processing}>Complete Payment</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
