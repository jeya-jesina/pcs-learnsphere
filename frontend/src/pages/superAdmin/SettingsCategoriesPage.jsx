import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function SettingsCategoriesPage() {
  const [categories, setCategories] = useState([]);
  const [settings, setSettings] = useState([]);
  const [newCat, setNewCat] = useState({ name: '', description: '' });
  const [deleteCat, setDeleteCat] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, sRes] = await Promise.all([
        api.get('/super-admin/categories'),
        api.get('/super-admin/settings'),
      ]);
      setCategories(cRes.data.categories || []);
      setSettings(sRes.data.settings || []);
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
    Promise.all([api.get('/super-admin/categories'), api.get('/super-admin/settings')])
      .then(([cRes, sRes]) => {
        if (!active) return;
        setCategories(cRes.data.categories || []);
        setSettings(sRes.data.settings || []);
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

  const addCategory = async (e) => {
    e.preventDefault();
    try {
      await api.post('/super-admin/categories', newCat);
      toast.success('Category added.');
      setNewCat({ name: '', description: '' });
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const confirmDeleteCategory = async () => {
    if (!deleteCat) return;
    setSaving(true);
    try {
      await api.delete(`/super-admin/categories/${deleteCat.id}`);
      toast.success('Category removed.');
      setDeleteCat(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/super-admin/settings', { settings });
      toast.success('Platform settings saved.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Categories & Settings' }]}
        title="Categories & Platform Settings"
        subtitle="Configure LMS course categories, registration policies, and payment defaults."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#11156B]">Course Categories</h2>
          <form onSubmit={addCategory} className="space-y-3 rounded-xl bg-[#F6F8FC] p-4 border border-[#E2E7FB]">
            <Input label="Category Name" placeholder="Enter category name" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} required />
            <Input label="Description" placeholder="Enter category description" value={newCat.description} onChange={(e) => setNewCat({ ...newCat, description: e.target.value })} />
            <Button type="submit" size="sm"><Plus className="h-4 w-4" />Add Category</Button>
          </form>

          <div className="space-y-2">
            {categories.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">No categories added yet.</p>
            ) : (
              categories.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] px-4 py-3">
                  <div>
                    <p className="text-sm font-bold text-[#11156B]">{cat.name}</p>
                    <p className="text-xs text-slate-500">
                      {cat.courses_count || 0} {(cat.courses_count || 0) === 1 ? 'course' : 'courses'} · {cat.modules_count ?? 0} {(cat.modules_count ?? 0) === 1 ? 'module' : 'modules'} · {cat.description || '—'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteCat(cat)}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Delete category"
                    aria-label={`Delete ${cat.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Platform Configuration</h2>
          <form onSubmit={saveSettings} className="space-y-3.5">
            {settings.map((item, idx) => (
              <Input
                key={item.key}
                label={item.key.replace(/_/g, ' ').toUpperCase()}
                placeholder={`Enter ${item.key.replace(/_/g, ' ').toLowerCase()}`}
                value={item.value || ''}
                onChange={(e) => {
                  const next = [...settings];
                  next[idx] = { ...item, value: e.target.value };
                  setSettings(next);
                }}
              />
            ))}
            <Button type="submit" loading={saving}><Save className="h-4 w-4" />Save All Settings</Button>
          </form>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(deleteCat)}
        onClose={() => setDeleteCat(null)}
        onConfirm={confirmDeleteCategory}
        title="Remove Course Category"
        message={`Delete category "${deleteCat?.name}"? Categories with existing courses cannot be removed.`}
        confirmLabel="Remove"
        loading={saving}
      />
    </div>
  );
}
