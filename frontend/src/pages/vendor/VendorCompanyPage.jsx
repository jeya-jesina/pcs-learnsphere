import { useEffect, useState } from 'react';
import { Building2, Save, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function VendorCompanyPage() {
  const { refreshMe } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [form, setForm] = useState({
    company_name: '',
    contact_person: '',
    phone: '',
    address: '',
    brand_color: '#2638A8',
  });

  const loadCompany = () => {
    setLoading(true);
    setError(null);
    api
      .get('/vendor/company')
      .then(({ data }) => {
        const c = data.company;
        setForm({
          company_name: c.company_name || '',
          contact_person: c.contact_person || '',
          phone: c.phone || '',
          address: c.address || '',
          brand_color: c.brand_color || '#2638A8',
        });
        setLogoPreview(c.company_logo_url || null);
      })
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
      .get('/vendor/company')
      .then(({ data }) => {
        if (!active) return;
        const c = data.company;
        setForm({
          company_name: c.company_name || '',
          contact_person: c.contact_person || '',
          phone: c.phone || '',
          address: c.address || '',
          brand_color: c.brand_color || '#2638A8',
        });
        setLogoPreview(c.company_logo_url || null);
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

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (logoFile) fd.append('company_logo', logoFile);

      const { data } = await api.post('/vendor/company', fd);
      toast.success(data.message);
      setLogoPreview(data.company.company_logo_url);
      await refreshMe();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCompany} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/vendor/dashboard' }, { label: 'Company Profile' }]}
        title="Company Profile & Branding"
        subtitle="Manage your organization identity, logo, and primary contact info."
      />

      <Card className="p-6 max-w-3xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="flex flex-wrap items-center gap-5 pb-4 border-b border-[#EDF1FE]">
            {logoPreview ? (
              <img src={logoPreview} alt="Company Logo" className="h-16 w-16 rounded-2xl object-cover border border-[#d8dff8]" />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#2638A8]">
                <Building2 className="h-7 w-7" />
              </div>
            )}
            <label className="inline-flex items-center gap-2 rounded-xl border border-[#d8dff8] bg-[#F6F8FC] px-4 py-2 text-xs font-semibold text-[#11156B] cursor-pointer hover:bg-[#EEF2FF]">
              <Upload className="h-4 w-4" />
              Upload Company Logo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setLogoFile(file);
                    setLogoPreview(URL.createObjectURL(file));
                  }
                }}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Company Name" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} required />
            <Input label="Contact Person" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} required />
            <Input label="Phone Number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
            <Input label="Brand Color Hex" type="color" value={form.brand_color} onChange={(e) => setForm({ ...form, brand_color: e.target.value })} className="h-11 p-1" />
          </div>
          <Textarea label="Company Address" rows={3} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required />
          <Button type="submit" loading={saving}><Save className="h-4 w-4" />Save Company Profile</Button>
        </form>
      </Card>
    </div>
  );
}
