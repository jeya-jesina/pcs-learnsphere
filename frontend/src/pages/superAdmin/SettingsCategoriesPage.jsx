import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function SettingsCategoriesPage() {
  const [categories, setCategories] = useState([]);
  const [settings, setSettings] = useState([]);
  const [newCat, setNewCat] = useState({ name: '', description: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    try {
      const [cRes, sRes] = await Promise.all([
        api.get('/super-admin/categories'),
        api.get('/super-admin/settings'),
      ]);
      setCategories(cRes.data.categories || []);
      setSettings(sRes.data.settings || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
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

  const deleteCategory = async (id) => {
    try {
      await api.delete(`/super-admin/categories/${id}`);
      toast.success('Category removed.');
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Categories & Platform Settings</h1>
        <p className="text-sm text-[#5c638a]">Configure LMS course categories, registration policies, and payment defaults.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <h2 className="font-bold text-[#11156B]">Course Categories</h2>
          <form onSubmit={addCategory} className="space-y-3 rounded-xl bg-[#F5F7FF] p-4 border border-[#E2E7FB]">
            <Input label="Category Name" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} required />
            <Input label="Description" value={newCat.description} onChange={(e) => setNewCat({ ...newCat, description: e.target.value })} />
            <Button type="submit" size="sm"><Plus className="h-4 w-4" />Add Category</Button>
          </form>

          <div className="space-y-2">
            {categories.map((cat) => (
              <div key={cat.id} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-[#11156B]">{cat.name}</p>
                  <p className="text-xs text-[#5c638a]">{cat.courses_count} courses · {cat.description || '—'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteCategory(cat.id)}
                  className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Delete category"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="font-bold text-[#11156B] mb-4">Platform Configuration</h2>
          <form onSubmit={saveSettings} className="space-y-3.5">
            {settings.map((item, idx) => (
              <Input
                key={item.key}
                label={item.key.replace(/_/g, ' ').toUpperCase()}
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
    </div>
  );
}
