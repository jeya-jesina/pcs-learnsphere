import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Building2,
  Image as ImageIcon,
  LayoutTemplate,
  Palette,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PcsLogo } from '../../components/ui/PcsLogo';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

const DEFAULT_TEMPLATE = {
  enabled: false,
  mode: 'template',
  preset_id: 'pcs_classic',
  issuer_name: '',
  title: 'Certificate of Completion',
  subtitle: 'has successfully completed',
  signatory_name: '',
  signatory_title: '',
  accent_color: '#11156B',
  footer_text: '',
  show_company_name: true,
  hide_pcs_branding: false,
  custom_background_url: null,
  custom_logo_url: null,
};

const TEMPLATE_PRESETS = [
  {
    id: 'pcs_classic',
    name: 'PCS Classic Navy',
    description: 'Standard PCS LearnSphere wording with classic navy accents.',
    accent_color: '#11156B',
    title: 'Certificate of Completion',
    subtitle: 'has successfully completed',
    footer_text: 'Verified by PCS LearnSphere',
  },
  {
    id: 'corporate_executive',
    name: 'Corporate Excellence',
    description: 'Royal blue styling tailored for enterprise training programs.',
    accent_color: '#2638A8',
    title: 'Certificate of Achievement',
    subtitle: 'for successfully completing the enterprise training program in',
    footer_text: 'Corporate Skills Credential',
  },
  {
    id: 'academic_honors',
    name: 'Academic Honors',
    description: 'Emerald green accent design ideal for colleges and universities.',
    accent_color: '#047857',
    title: 'Certificate of Distinction',
    subtitle: 'is hereby awarded honors for successfully completing',
    footer_text: 'Academic Excellence Program',
  },
  {
    id: 'modern_maroon',
    name: 'Executive Crimson',
    description: 'Bold crimson accent layout for bootcamps and workshops.',
    accent_color: '#9F1239',
    title: 'Credential of Mastery',
    subtitle: 'has demonstrated practical proficiency in',
    footer_text: 'Industry Readiness Verified',
  },
];

const ACCENT_PRESETS = [
  { color: '#11156B', label: 'PCS Navy' },
  { color: '#2638A8', label: 'Royal Blue' },
  { color: '#047857', label: 'Emerald' },
  { color: '#9F1239', label: 'Crimson' },
  { color: '#92400E', label: 'Bronze Gold' },
];

export function VendorCertificateCustomizePage() {
  const navigate = useNavigate();
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [companyName, setCompanyName] = useState('');
  const [companyLogoUrl, setCompanyLogoUrl] = useState(null);
  const [bgFile, setBgFile] = useState(null);
  const [bgPreview, setBgPreview] = useState(null);
  const [removeBg, setRemoveBg] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [removeLogo, setRemoveLogo] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadTemplate = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get('/vendor/certificate-template')
      .then(({ data }) => {
        const loaded = { ...DEFAULT_TEMPLATE, ...(data?.certificate_template || {}) };
        setTemplate(loaded);
        setCompanyName(data?.company_name || '');
        setCompanyLogoUrl(data?.company_logo_url || null);
        setBgPreview(loaded.custom_background_url || null);
        setLogoPreview(loaded.custom_logo_url || null);
        setBgFile(null);
        setLogoFile(null);
        setRemoveBg(false);
        setRemoveLogo(false);
      })
      .catch((err) => {
        const msg = getApiErrorMessage(err, 'Failed to load certificate settings.');
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadTemplate();
  }, [loadTemplate]);

  const applyPreset = (preset) => {
    setTemplate((prev) => ({
      ...prev,
      enabled: true,
      mode: 'template',
      preset_id: preset.id,
      accent_color: preset.accent_color,
      title: preset.title,
      subtitle: preset.subtitle,
      footer_text: preset.footer_text,
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('enabled', template.enabled ? '1' : '0');
      fd.append('mode', template.mode || 'template');
      fd.append('preset_id', template.preset_id || 'pcs_classic');
      fd.append('issuer_name', template.issuer_name || '');
      fd.append('title', template.title || '');
      fd.append('subtitle', template.subtitle || '');
      fd.append('signatory_name', template.signatory_name || '');
      fd.append('signatory_title', template.signatory_title || '');
      fd.append('accent_color', template.accent_color || '#11156B');
      fd.append('footer_text', template.footer_text || '');
      fd.append('show_company_name', template.show_company_name ? '1' : '0');
      fd.append('hide_pcs_branding', template.hide_pcs_branding ? '1' : '0');
      if (removeBg) fd.append('remove_custom_background', '1');
      if (removeLogo) fd.append('remove_custom_logo', '1');
      if (bgFile) fd.append('custom_background', bgFile);
      if (logoFile) fd.append('custom_logo', logoFile);

      const { data } = await api.post('/vendor/certificate-template', fd);
      toast.success(data.message || 'Certificate customization saved.');
      navigate('/vendor/reports');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      const { data } = await api.delete('/vendor/certificate-template');
      setTemplate(DEFAULT_TEMPLATE);
      setBgFile(null);
      setBgPreview(null);
      setLogoFile(null);
      setLogoPreview(null);
      setRemoveBg(false);
      setRemoveLogo(false);
      toast.success(data.message || 'Reset to standard PCS certificate template.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadTemplate} />;

  const activeAccent = template.enabled ? (template.accent_color || '#11156B') : '#2638A8';
  const showCustomArtwork = template.enabled && template.mode === 'custom';
  const effectiveLogo = logoPreview || (showCustomArtwork ? companyLogoUrl : null);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: '/vendor/dashboard' },
          { label: 'Reports & Certificates', to: '/vendor/reports' },
          { label: 'Customize Certificate' },
        ]}
        title="Certificate Customization (Optional)"
        subtitle="Choose a built-in certificate template and edit it, or build a custom company certificate design. Customization is optional — the standard PCS template applies automatically if left disabled."
        actions={
          <Link to="/vendor/reports">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" /> Back to Reports & Certificates
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Mode Selection & Editor */}
        <div className="xl:col-span-7 space-y-5">
          <Card className="p-5 space-y-4">
            <label className="flex items-start justify-between gap-4 rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 cursor-pointer">
              <div className="space-y-1">
                <p className="font-display text-sm font-bold text-[#11156B]">
                  Enable Custom Certificate for {companyName || 'Your Organization'}
                </p>
                <p className="text-xs text-slate-600">
                  Optional setting. Leave disabled to continue issuing standard PCS LearnSphere certificates automatically.
                </p>
              </div>
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#2638A8]"
                checked={Boolean(template.enabled)}
                onChange={(e) => setTemplate((p) => ({ ...p, enabled: e.target.checked }))}
              />
            </label>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                Choose Customization Option
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTemplate((p) => ({ ...p, enabled: true, mode: 'template' }))}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                    template.mode !== 'custom'
                      ? 'border-[#2638A8] bg-[#EEF2FF]/70 ring-1 ring-[#2638A8]'
                      : 'border-[#E2E7FB] bg-white hover:border-[#4F6BED]'
                  }`}
                >
                  <LayoutTemplate className="h-5 w-5 text-[#2638A8] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-display text-sm font-bold text-[#11156B]">Edit Built-in Template</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Pick a ready-made template and edit heading, wording, signatory, footer, and colors.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTemplate((p) => ({ ...p, enabled: true, mode: 'custom' }))}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                    template.mode === 'custom'
                      ? 'border-[#2638A8] bg-[#EEF2FF]/70 ring-1 ring-[#2638A8]'
                      : 'border-[#E2E7FB] bg-white hover:border-[#4F6BED]'
                  }`}
                >
                  <Building2 className="h-5 w-5 text-[#2638A8] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-display text-sm font-bold text-[#11156B]">Custom Company Certificate</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Customize with your own company background artwork, company logo, branding, and custom text.
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </Card>

          {template.mode !== 'custom' ? (
            <Card className="p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-[#2638A8]" />
                <h2 className="font-display text-sm font-bold text-[#11156B]">Built-in Certificate Templates</h2>
              </div>
              <p className="text-xs text-slate-500">
                Select a template below to load its design and customize any fields as needed.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {TEMPLATE_PRESETS.map((preset) => {
                  const selected = template.preset_id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                        selected
                          ? 'border-[#2638A8] bg-[#F5F7FF] shadow-xs'
                          : 'border-[#E2E7FB] bg-white hover:border-[#4F6BED]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-[#11156B]">{preset.name}</span>
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white shadow-xs"
                          style={{ backgroundColor: preset.accent_color }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">{preset.description}</p>
                    </button>
                  );
                })}
              </div>
            </Card>
          ) : (
            <Card className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-[#2638A8]" />
                <h2 className="font-display text-sm font-bold text-[#11156B]">
                  Company Certificate Design & Assets (Optional)
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-dashed border-[#CBD5F5] bg-[#F8FAFF] p-3.5 space-y-2 text-xs">
                  <p className="font-semibold text-[#11156B]">Custom Certificate Background Image</p>
                  <p className="text-[11px] text-slate-500">PNG, JPG, or WEBP artwork up to 5 MB.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8dff8] bg-white px-3 py-1.5 font-semibold text-[#11156B] cursor-pointer hover:bg-[#EEF2FF]">
                      <Upload className="h-3.5 w-3.5" />
                      {bgPreview ? 'Replace Artwork' : 'Upload Artwork'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setBgFile(file);
                            setBgPreview(URL.createObjectURL(file));
                            setRemoveBg(false);
                          }
                        }}
                      />
                    </label>
                    {bgPreview && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setBgFile(null);
                          setBgPreview(null);
                          setRemoveBg(true);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" /> Remove
                      </Button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-dashed border-[#CBD5F5] bg-[#F8FAFF] p-3.5 space-y-2 text-xs">
                  <p className="font-semibold text-[#11156B]">Company Seal / Certificate Logo</p>
                  <p className="text-[11px] text-slate-500">PNG, JPG, WEBP, or SVG up to 2 MB.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8dff8] bg-white px-3 py-1.5 font-semibold text-[#11156B] cursor-pointer hover:bg-[#EEF2FF]">
                      <Upload className="h-3.5 w-3.5" />
                      {logoPreview ? 'Replace Logo' : 'Upload Logo'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setLogoFile(file);
                            setLogoPreview(URL.createObjectURL(file));
                            setRemoveLogo(false);
                          }
                        }}
                      />
                    </label>
                    {logoPreview && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setLogoFile(null);
                          setLogoPreview(null);
                          setRemoveLogo(true);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" /> Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(template.hide_pcs_branding)}
                  onChange={(e) => setTemplate((p) => ({ ...p, hide_pcs_branding: e.target.checked }))}
                />
                <span>Show only {companyName || 'your organization'} branding (hide default PCS branding)</span>
              </label>
            </Card>
          )}

          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-[#2638A8]" />
              <h2 className="font-display text-sm font-bold text-[#11156B]">
                Edit Certificate Details (All Fields Optional)
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Header / Issuer Name"
                placeholder={`e.g. ${companyName || 'Organization Name'} × PCS`}
                value={template.issuer_name}
                onChange={(e) => setTemplate((p) => ({ ...p, issuer_name: e.target.value }))}
              />
              <Input
                label="Certificate Heading"
                placeholder="Certificate of Completion"
                value={template.title}
                onChange={(e) => setTemplate((p) => ({ ...p, title: e.target.value }))}
              />
              <Input
                label="Completion Line / Subtitle"
                placeholder="has successfully completed"
                value={template.subtitle}
                onChange={(e) => setTemplate((p) => ({ ...p, subtitle: e.target.value }))}
              />
              <Input
                label="Footer Note"
                placeholder="e.g. Verified Industry Training Program"
                value={template.footer_text}
                onChange={(e) => setTemplate((p) => ({ ...p, footer_text: e.target.value }))}
              />
              <Input
                label="Authorized Signatory Name"
                placeholder="e.g. Dr. Ramesh Kumar"
                value={template.signatory_name}
                onChange={(e) => setTemplate((p) => ({ ...p, signatory_name: e.target.value }))}
              />
              <Input
                label="Signatory Designation"
                placeholder="e.g. Dean / Training Director"
                value={template.signatory_title}
                onChange={(e) => setTemplate((p) => ({ ...p, signatory_title: e.target.value }))}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div>
                <p className="text-xs font-semibold text-[#171A35] mb-1.5">Accent Color</p>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.color}
                      type="button"
                      onClick={() => setTemplate((p) => ({ ...p, accent_color: preset.color }))}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                        template.accent_color === preset.color
                          ? 'border-[#11156B] bg-[#EEF2FF] text-[#11156B]'
                          : 'border-[#E2E7FB] bg-white text-slate-600'
                      }`}
                    >
                      <span className="h-3 w-3 rounded-full" style={{ backgroundColor: preset.color }} />
                      {preset.label}
                    </button>
                  ))}
                  <input
                    type="color"
                    value={template.accent_color || '#11156B'}
                    onChange={(e) => setTemplate((p) => ({ ...p, accent_color: e.target.value }))}
                    aria-label="Custom accent color"
                    className="h-7 w-9 rounded border border-[#E2E7FB] bg-white p-0.5 cursor-pointer"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.show_company_name ?? true}
                  onChange={(e) => setTemplate((p) => ({ ...p, show_company_name: e.target.checked }))}
                />
                <span>Show organization name on certificate</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF1FE] pt-4">
              <Button type="button" variant="outline" loading={saving} onClick={handleReset}>
                <RotateCcw className="h-4 w-4" /> Reset to Standard Default
              </Button>
              <Button type="submit" loading={saving}>
                <Save className="h-4 w-4" /> Save Certificate Design
              </Button>
            </div>
          </Card>
        </div>

        {/* Right 5 Cols: Live Full Certificate Preview */}
        <div className="xl:col-span-5 xl:sticky xl:top-6 space-y-4">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#11156B]">Live Certificate Preview</h2>
              <Badge tone={template.enabled ? 'blue' : 'neutral'}>
                {!template.enabled
                  ? 'Standard PCS Default'
                  : template.mode === 'custom'
                  ? 'Custom Company Design'
                  : 'Edited Template'}
              </Badge>
            </div>

            <div
              className="relative overflow-hidden rounded-2xl border-2 bg-gradient-to-br from-white via-[#F8FAFF] to-[#EEF2FF] p-6 space-y-4 text-xs"
              style={{
                borderColor: activeAccent,
                ...(showCustomArtwork && bgPreview
                  ? {
                      backgroundImage: `linear-gradient(rgba(255,255,255,0.86), rgba(255,255,255,0.92)), url(${bgPreview})`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }
                  : {}),
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {effectiveLogo && (
                    <img
                      src={effectiveLogo}
                      alt={companyName || 'Organization Logo'}
                      className="h-8 w-auto max-w-[110px] object-contain"
                    />
                  )}
                  {!(template.enabled && template.hide_pcs_branding) && <PcsLogo className="h-7 w-auto shrink-0" />}
                  {template.enabled && template.issuer_name && (
                    <span className="truncate text-xs font-bold" style={{ color: activeAccent }}>
                      · {template.issuer_name}
                    </span>
                  )}
                </div>
                <Badge tone="success">Verified</Badge>
              </div>

              <div className="space-y-1.5 pt-2">
                <p
                  className="text-[11px] font-bold uppercase tracking-widest"
                  style={{ color: template.enabled ? activeAccent : '#4F6BED' }}
                >
                  {(template.enabled && template.title) || 'Certificate of Completion'}
                </p>
                <h3 className="font-display text-xl font-extrabold text-[#11156B]">Sample Student Name</h3>
                <p className="text-slate-600">
                  {(template.enabled && template.subtitle) || 'has successfully completed'}
                </p>
                <p className="text-base font-bold" style={{ color: activeAccent }}>
                  Full Stack Enterprise Program
                </p>
                <p className="text-slate-600">
                  Duration: 8 Weeks · Start: 01 Oct 2026 · End: 25 Nov 2026
                </p>
              </div>

              <div className="border-t border-[#d8dff8] pt-3 space-y-1">
                <p className="text-[11px] font-semibold text-[#11156B]">
                  Authorized Signature:{' '}
                  {template.enabled && (template.signatory_name || template.signatory_title)
                    ? [template.signatory_name, template.signatory_title].filter(Boolean).join(', ')
                    : template.enabled && template.hide_pcs_branding
                    ? companyName || 'Authorized Signatory'
                    : 'Director, Pavitha Consultancy Services (PCS)'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {(template.enabled && template.footer_text) ||
                    (template.enabled && template.hide_pcs_branding
                      ? `Issued by ${companyName || 'Organization'}`
                      : 'Verified by PCS LearnSphere')}
                  {(!template.enabled || template.show_company_name) && companyName ? ` · ${companyName}` : ''}
                </p>
                <p className="font-mono text-[11px] font-bold text-[#11156B] pt-1">PCS-CERT-2026-0001</p>
              </div>
            </div>
          </Card>
        </div>
      </form>
    </div>
  );
}
