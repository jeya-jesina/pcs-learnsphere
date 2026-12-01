import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, PlayCircle, Search, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatCurrency, getApiErrorMessage } from '../../utils/formatters';

export function StudentCatalogPage() {
  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [loading, setLoading] = useState(true);
  const [checkoutOrder, setCheckoutOrder] = useState(null);
  const [processing, setProcessing] = useState(false);

  const loadCatalog = async () => {
    try {
      const [crsRes, catRes] = await Promise.all([
        api.get('/courses', {
          params: {
            catalog: 1,
            search: search || undefined,
            category_id: categoryId || undefined,
          },
        }),
        api.get('/categories'),
      ]);
      setCourses(crsRes.data.courses || []);
      setCategories(catRes.data.categories || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, [categoryId]);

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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Course Catalog</h1>
        <p className="text-sm text-[#5c638a]">Browse corporate & public courses, view pricing, and enroll instantly.</p>
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 flex gap-2">
            <div className="flex-1">
              <Input icon={Search} placeholder="Search courses..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Button onClick={loadCatalog}>Search</Button>
          </div>
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>{cat.name}</option>
            ))}
          </Select>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {courses.map((course) => (
          <Card key={course.id} hover className="overflow-hidden flex flex-col justify-between">
            <div>
              <div className="h-32 pcs-gradient-primary p-4 flex items-end justify-between text-white">
                <Badge tone="navy">{course.category?.name}</Badge>
                <span className="rounded-lg bg-white/20 px-2.5 py-1 text-xs font-bold">
                  {Number(course.price) > 0 ? formatCurrency(course.price) : 'Free'}
                </span>
              </div>
              <div className="p-5 space-y-2">
                <h3 className="font-display text-base font-extrabold text-[#11156B]">{course.title}</h3>
                <p className="text-xs text-[#5c638a] line-clamp-3">{course.description}</p>
                <p className="text-xs text-[#171A35] pt-1">
                  By <span className="font-semibold">{course.instructor?.name}</span> · {course.duration} · {course.skill_level}
                </p>
              </div>
            </div>
            <div className="border-t border-[#EDF1FE] p-4 flex items-center gap-2 bg-[#F5F7FF]/60">
              <Link to={`/student/courses/${course.id}`} className="flex-1">
                <Button variant="outline" size="sm" className="w-full">Preview</Button>
              </Link>
              {course.is_enrolled ? (
                <Link to={`/student/courses/${course.id}`} className="flex-1">
                  <Button size="sm" className="w-full"><PlayCircle className="h-3.5 w-3.5" />Continue</Button>
                </Link>
              ) : (
                <Button size="sm" className="flex-1" onClick={() => startEnrollment(course)} loading={processing}>
                  <CreditCard className="h-3.5 w-3.5" />
                  {Number(course.price) > 0 ? 'Buy & Enroll' : 'Enroll Free'}
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      <Modal open={Boolean(checkoutOrder)} onClose={() => setCheckoutOrder(null)} title="Course Payment (Razorpay Test Mode)">
        {checkoutOrder && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F5F7FF] p-4 border border-[#E2E7FB]">
              <p className="text-xs font-semibold text-[#4F6BED]">Order {checkoutOrder.gateway_order_id}</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{checkoutOrder.course_title}</p>
              <p className="mt-1 text-base font-bold text-[#2638A8]">{formatCurrency(checkoutOrder.amount)}</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#5c638a]">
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
