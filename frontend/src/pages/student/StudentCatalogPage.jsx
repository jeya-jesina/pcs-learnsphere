import { useCallback, useEffect, useMemo, useState } from 'react';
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

  const loadCatalog = useCallback(async () => {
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
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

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
      if (sortBy === 'price_asc') return Number(a.effective_price ?? a.price) - Number(b.effective_price ?? b.price);
      if (sortBy === 'price_desc') return Number(b.effective_price ?? b.price) - Number(a.effective_price ?? a.price);
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      return new Date(b.created_at) - new Date(a.created_at);
    });
  }, [courses, search, categoryId, levelFilter, sortBy]);

  const startEnrollment = async (course) => {
    setProcessing(true);
    try {
      if (course.enrollment_status === 'awaiting_payment') {
        const { data } = await api.post('/payments/course-order', { course_id: course.id });
        setCheckoutOrder(data.order);
      } else {
        const { data } = await api.post('/enrollments/request', {
          course_id: course.id,
          offering_id: course.offering?.id || null,
        });
        toast.success(data.message);
        loadCatalog();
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
        title="Course Catalog & Offerings"
        subtitle="Browse global PCS and company-offered courses and submit enrollment requests."
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <Input
              placeholder="Search by course title, topic, or trainer..."
              icon={Search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="md:col-span-3">
            <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </Select>
          </div>
          <div className="md:col-span-2">
            <Select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
              <option value="">All Levels</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </Select>
          </div>
          <div className="md:col-span-2">
            <Select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="newest">Newest</option>
              <option value="price_asc">Fee: Low to High</option>
              <option value="price_desc">Fee: High to Low</option>
              <option value="title">Title A–Z</option>
            </Select>
          </div>
        </div>
      </Card>

      {filteredCourses.length === 0 ? (
        <EmptyState
          icon={SlidersHorizontal}
          title="No matching courses found"
          description="Try clearing your search or category filter."
          action={
            <Button variant="outline" onClick={() => { setSearch(''); setCategoryId(''); setLevelFilter(''); }}>
              Clear Filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredCourses.map((course) => {
            const fee = Number(course.effective_price ?? course.price ?? 0);
            const isPendingApproval = ['pending', 'under_review', 'trainer_required', 'trainer_confirmed'].includes(course.enrollment_status);
            const isAwaitingPayment = course.enrollment_status === 'awaiting_payment';

            return (
              <Card key={course.id} hover className="overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="relative h-40 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-5 flex flex-col justify-between text-white">
                    {course.thumbnail_url && (
                      <img src={course.thumbnail_url} alt={course.title} className="absolute inset-0 h-full w-full object-cover opacity-25" />
                    )}
                    <div className="relative z-10 flex items-center justify-between gap-2">
                      <Badge tone="blue">{course.category?.name}</Badge>
                      <Badge status={course.skill_level}>{course.skill_level}</Badge>
                    </div>
                    <h3 className="relative z-10 font-display text-lg font-extrabold leading-snug line-clamp-2">
                      {course.title}
                    </h3>
                  </div>

                  <div className="p-5 space-y-3">
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{course.description}</p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1"><User className="h-3.5 w-3.5 text-[#4F6BED]" />{course.instructor?.name}</span>
                      <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-[#4F6BED]" />{course.duration}</span>
                    </div>
                    {course.offering?.schedule_summary && (
                      <p className="text-[11px] font-medium text-[#2638A8]">
                        Schedule: {course.offering.schedule_summary}
                      </p>
                    )}
                    {course.is_enrolled && course.enrollment && (
                      <ProgressBar value={course.enrollment.progress_percent} label="Your Progress" />
                    )}
                  </div>
                </div>

                <div className="border-t border-[#EDF1FE] bg-[#F8FAFF] px-5 py-3.5 flex items-center justify-between gap-2">
                  <span className="font-display text-base font-extrabold text-[#11156B]">
                    {fee > 0 ? formatCurrency(fee) : 'Free'}
                  </span>
                  <div className="flex items-center gap-2">
                    <Link to={`/student/courses/${course.id}`}>
                      <Button size="sm" variant="outline">
                        <BookOpen className="h-3.5 w-3.5" />
                        Details
                      </Button>
                    </Link>
                    {course.is_enrolled ? (
                      <Link to={`/student/courses/${course.id}?mode=learn`}>
                        <Button size="sm" variant="secondary">
                          <PlayCircle className="h-3.5 w-3.5" />
                          Study
                        </Button>
                      </Link>
                    ) : isPendingApproval ? (
                      <Badge status={course.enrollment_status}>{course.enrollment_status?.replace('_', ' ')}</Badge>
                    ) : (
                      <Button size="sm" onClick={() => startEnrollment(course)} loading={processing}>
                        <CreditCard className="h-3.5 w-3.5" />
                        {isAwaitingPayment ? 'Pay Now' : 'Request Enroll'}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(checkoutOrder)}
        onClose={() => setCheckoutOrder(null)}
        title="Course Enrollment Checkout"
        subtitle="Complete payment to activate your approved enrollment"
      >
        {checkoutOrder && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F6F8FC] p-4 border border-[#E2E7FB]">
              <p className="text-xs font-semibold uppercase text-[#4F6BED]">Order {checkoutOrder.gateway_order_id}</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{checkoutOrder.course_title}</p>
              <p className="mt-1 text-base font-bold text-[#2638A8]">{formatCurrency(checkoutOrder.amount)}</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Mode: {checkoutOrder.mode}. Ref: {checkoutOrder.transaction_reference}</span>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCheckoutOrder(null)}>Cancel</Button>
              <Button onClick={confirmPayment} loading={processing}>Confirm Payment</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
