import { useEffect, useState } from 'react';
import { Check, Edit3, Plus, Shield } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatCurrency, getApiErrorMessage } from '../../utils/formatters';

export function PlansAdminPage() {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    description: '',
    price: '9999',
    duration_days: '90',
    billing_cycle: 'quarterly',
    max_trainers: '15',
    max_students: '300',
    max_courses: '50',
    features_text: 'Dedicated tenant workspace\nLive classes & attendance\nCertificates & reports',
    is_popular: false,
    is_active: true,
  });

  const loadPlans = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/super-admin/plans');
      setPlans(data.plans || []);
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
    api
      .get('/super-admin/plans')
      .then(({ data }) => {
        if (active) setPlans(data.plans || []);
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

  const openModal = (plan = null) => {
    setEditingPlan(plan);
    if (plan) {
      setForm({
        name: plan.name,
        description: plan.description || '',
        price: String(plan.price),
        duration_days: String(plan.duration_days),
        billing_cycle: plan.billing_cycle,
        max_trainers: String(plan.max_trainers),
        max_students: String(plan.max_students),
        max_courses: String(plan.max_courses),
        features_text: (plan.features || []).join('\n'),
        is_popular: Boolean(plan.is_popular),
        is_active: Boolean(plan.is_active),
      });
    } else {
      setForm({
        name: '',
        description: '',
        price: '9999',
        duration_days: '90',
        billing_cycle: 'quarterly',
        max_trainers: '15',
        max_students: '300',
        max_courses: '50',
        features_text: 'Dedicated tenant workspace\nLive classes & attendance\nCertificates & reports',
        is_popular: false,
        is_active: true,
      });
    }
    setModalOpen(true);
  };

  const savePlan = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        description: form.description,
        price: Number(form.price),
        duration_days: Number(form.duration_days),
        billing_cycle: form.billing_cycle,
        max_trainers: Number(form.max_trainers),
        max_students: Number(form.max_students),
        max_courses: Number(form.max_courses),
        features: form.features_text.split('\n').map((s) => s.trim()).filter(Boolean),
        is_popular: form.is_popular,
        is_active: form.is_active,
      };
      if (editingPlan) {
        await api.put(`/super-admin/plans/${editingPlan.id}`, payload);
        toast.success('Subscription plan updated.');
      } else {
        await api.post('/super-admin/plans', payload);
        toast.success('Subscription plan created.');
      }
      setModalOpen(false);
      loadPlans();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadPlans} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Subscription Plans' }]}
        title="Configurable Subscription Plans"
        subtitle="Configure vendor pricing tiers, duration, capacity limits, and features."
        actions={
          <Button onClick={() => openModal()}>
            <Plus className="h-4 w-4" />
            New Subscription Plan
          </Button>
        }
      />

      {plans.length === 0 ? (
        <EmptyState
          icon={Shield}
          title="No subscription plans configured"
          description="Create your first subscription plan so approved vendor companies can activate their academies."
          action={<Button onClick={() => openModal()}><Plus className="h-4 w-4" />Create First Plan</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {plans.map((plan) => (
            <Card key={plan.id} hover className={`p-6 flex flex-col justify-between ${plan.is_popular ? 'border-[#4F6BED] ring-2 ring-[#4F6BED]/15' : ''}`}>
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="h-5 w-5 text-[#2638A8]" />
                    <h3 className="font-display text-lg font-extrabold text-[#11156B]">{plan.name}</h3>
                  </div>
                  {plan.is_popular && <Badge tone="navy">Popular</Badge>}
                </div>
                <p className="mt-2 text-xs text-slate-500">{plan.description}</p>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="font-display text-3xl font-extrabold text-[#11156B]">{formatCurrency(plan.price)}</span>
                  <span className="text-xs font-medium text-slate-500">/ {plan.duration_days} days ({plan.billing_cycle})</span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-[#F6F8FC] p-3 text-center text-xs">
                  <div><p className="font-bold text-[#11156B]">{plan.max_trainers}</p><p className="text-slate-500">Trainers</p></div>
                  <div><p className="font-bold text-[#11156B]">{plan.max_students}</p><p className="text-slate-500">Students</p></div>
                  <div><p className="font-bold text-[#11156B]">{plan.max_courses}</p><p className="text-slate-500">Courses</p></div>
                </div>
                <ul className="mt-4 space-y-2">
                  {(plan.features || []).map((f, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-[#171A35]">
                      <Check className="h-4 w-4 shrink-0 text-[#2638A8]" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-[#EDF1FE] pt-4">
                <Badge status={plan.is_active ? 'active' : 'inactive'}>
                  {plan.is_active ? 'Active' : 'Archived'}
                </Badge>
                <Button size="sm" variant="secondary" onClick={() => openModal(plan)}>
                  <Edit3 className="h-3.5 w-3.5" /> Edit Plan
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editingPlan ? 'Edit Subscription Plan' : 'Create Subscription Plan'}>
        <form onSubmit={savePlan} className="space-y-3.5">
          <Input label="Plan Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Textarea label="Description" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="grid grid-cols-3 gap-3">
            <Input label="Price (INR)" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
            <Input label="Duration (Days)" type="number" value={form.duration_days} onChange={(e) => setForm({ ...form, duration_days: e.target.value })} required />
            <Select label="Cycle" value={form.billing_cycle} onChange={(e) => setForm({ ...form, billing_cycle: e.target.value })}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Input label="Max Trainers" type="number" value={form.max_trainers} onChange={(e) => setForm({ ...form, max_trainers: e.target.value })} required />
            <Input label="Max Students" type="number" value={form.max_students} onChange={(e) => setForm({ ...form, max_students: e.target.value })} required />
            <Input label="Max Courses" type="number" value={form.max_courses} onChange={(e) => setForm({ ...form, max_courses: e.target.value })} required />
          </div>
          <Textarea label="Features (one per line)" rows={3} value={form.features_text} onChange={(e) => setForm({ ...form, features_text: e.target.value })} />
          <div className="flex items-center gap-6 text-sm">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.is_popular} onChange={(e) => setForm({ ...form, is_popular: e.target.checked })} />
              <span>Mark Popular</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
              <span>Active</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Plan</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
