import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Building2, CheckCircle2, FileCheck2, Globe, Mail, MapPin, Phone, ShieldCheck, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage } from '../../utils/formatters';
import { getBrowserTimezone, inferTimezoneFromLocation } from '../../utils/timezone';
import {
  PHONE_INPUT_ATTRS,
  extractApiFieldErrors,
  sanitizePhoneInput,
  validateEmail,
  validateIndianPhone,
  validateUrl,
} from '../../utils/validation';

export function OrganizationRegisterPage() {
  const { registerOrganization } = useAuth();

  const [form, setForm] = useState({
    company_name: '',
    organization_type: 'College',
    contact_person: '',
    designation: 'Professor',
    company_email: '',
    phone: '',
    address: '',
    state: '',
    district: '',
    timezone: getBrowserTimezone(),
    website: '',
    registration_number: '',
    additional_info: '',
  });
  const [proofFile, setProofFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedApp, setSubmittedApp] = useState(null);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!form.company_name.trim()) nextErrors.company_name = 'Institution / Company name is required.';
    if (!form.contact_person.trim()) nextErrors.contact_person = 'Contact person name is required.';
    const emailErr = validateEmail(form.company_email, { required: true });
    if (emailErr) nextErrors.company_email = emailErr;
    const phoneErr = validateIndianPhone(form.phone, { required: true });
    if (phoneErr) nextErrors.phone = phoneErr;
    if (!form.address.trim()) nextErrors.address = 'Address is required.';
    if (!form.state.trim()) nextErrors.state = 'State is required.';
    if (!form.district.trim()) nextErrors.district = 'District is required.';
    const websiteErr = validateUrl(form.website, { required: false, label: 'Website URL' });
    if (websiteErr) nextErrors.website = websiteErr;
    if (!form.registration_number.trim()) nextErrors.registration_number = 'Registration / Proof ID number is required.';
    if (!proofFile) nextErrors.proof_document = 'Supporting organization proof document is required.';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v !== '' && v !== null) fd.append(k, v.trim());
      });
      fd.append('proof_document', proofFile);

      const res = await registerOrganization(fd);
      toast.success(res.message);
      setSubmittedApp(res.application);
    } catch (err) {
      const mapped = extractApiFieldErrors(err);
      if (Object.keys(mapped).length > 0) {
        setErrors((prev) => ({ ...prev, ...mapped }));
      }
      const msg = getApiErrorMessage(err, 'Organization registration failed.');
      setErrors((prev) => ({ ...prev, form: msg }));
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedApp) {
    return (
      <AuthSplitLayout
        headline="Organization Application Received"
        subheadline="Your institution or company registration is queued for verification by Pavitha Consultancy Services (PCS)."
      >
        <div className="rounded-3xl border border-[#E2E7FB] bg-white p-8 shadow-[0_12px_40px_-10px_rgba(17,21,107,0.12)] space-y-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="font-display text-2xl font-extrabold text-[#11156B]">
            Pending Verification
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Thank you for submitting the registration application for{' '}
            <strong className="text-[#11156B]">{submittedApp.company_name}</strong> ({submittedApp.organization_type}).
          </p>
          <div className="rounded-2xl border border-[#E2E7FB] bg-[#F6F8FC] p-4 text-xs text-slate-700 space-y-1.5">
            <p><strong>Status:</strong> Pending Super Admin Verification</p>
            <p><strong>Next Step:</strong> PCS Super Admin will review your organization details and proof document. Once approved, your unique <strong>Organization ID</strong> and secure password setup instructions will be emailed to your official email address.</p>
          </div>
          <Link to="/login">
            <Button variant="outline" className="w-full">
              <ArrowLeft className="h-4 w-4" /> Return to Portal Sign In
            </Button>
          </Link>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      headline="Partner With PCS LearnSphere"
      subheadline="External colleges, institutions, and companies can register as Organizations to manage their Students and track batch progress and certificates."
      maxWidthClass="max-w-[580px]"
    >
      <div className="rounded-3xl border border-[#E2E7FB] bg-white p-7 shadow-[0_12px_40px_-10px_rgba(17,21,107,0.12)]">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2638A8] hover:text-[#11156B]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </Link>
        <h2 className="mt-3 font-display text-2xl font-extrabold text-[#11156B]">
          Organization Registration
        </h2>
        <p className="mt-1 text-xs text-[#5c638a]">
          Submit your organization details and proof document. Accounts are activated only after PCS Super Admin verification.
        </p>

        {errors.form && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {errors.form}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 items-end gap-3.5">
            <Input
              label="Institution / Company Name"
              icon={Building2}
              placeholder="e.g. St. Joseph College"
              value={form.company_name}
              onChange={(e) => updateField('company_name', e.target.value)}
              error={errors.company_name}
              required
            />
            <Select
              label="Organization Type"
              value={form.organization_type}
              onChange={(e) => updateField('organization_type', e.target.value)}
              required
            >
              <option value="College">College</option>
              <option value="College Management">College Management</option>
              <option value="Institution">Institution</option>
              <option value="University">University</option>
              <option value="Company">Company</option>
              <option value="Training Partner">Training Partner</option>
              <option value="Other">Other</option>
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 items-end gap-3.5">
            <Input
              label="Contact Person Name"
              icon={User}
              placeholder="Full name"
              value={form.contact_person}
              onChange={(e) => updateField('contact_person', e.target.value)}
              error={errors.contact_person}
              required
            />
            <Select
              label="Designation"
              value={form.designation}
              onChange={(e) => updateField('designation', e.target.value)}
              required
            >
              <option value="Professor">Professor</option>
              <option value="HOD">HOD</option>
              <option value="Manager">Manager</option>
              <option value="Other">Other</option>
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 items-end gap-3.5">
            <Input
              label="Official Email"
              type="email"
              icon={Mail}
              placeholder="hod@college.edu"
              value={form.company_email}
              onChange={(e) => updateField('company_email', e.target.value)}
              error={errors.company_email}
              required
            />
            <Input
              label="Contact Number"
              icon={Phone}
              {...PHONE_INPUT_ATTRS}
              value={form.phone}
              onChange={(e) => {
                const { value, error } = sanitizePhoneInput(e.target.value);
                setForm((prev) => ({ ...prev, phone: value }));
                setErrors((prev) => ({ ...prev, phone: error || undefined }));
              }}
              onBlur={() => {
                const err = validateIndianPhone(form.phone, { required: true });
                setErrors((prev) => ({ ...prev, phone: err || undefined }));
              }}
              error={errors.phone}
              required
            />
          </div>

          <Textarea
            label="College / Company Address"
            rows={2}
            placeholder="Street address, campus or office park"
            value={form.address}
            onChange={(e) => updateField('address', e.target.value)}
            error={errors.address}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 items-end gap-3.5">
            <Input
              label="State"
              icon={MapPin}
              placeholder="e.g. Tamil Nadu"
              value={form.state}
              onChange={(e) => {
                const nextState = e.target.value;
                updateField('state', nextState);
                const inferred = inferTimezoneFromLocation(nextState, form.district, form.address);
                if (inferred) updateField('timezone', inferred);
              }}
              error={errors.state}
              required
            />
            <Input
              label="District"
              icon={MapPin}
              placeholder="e.g. Chennai"
              value={form.district}
              onChange={(e) => {
                const nextDistrict = e.target.value;
                updateField('district', nextDistrict);
                const inferred = inferTimezoneFromLocation(form.state, nextDistrict, form.address);
                if (inferred) updateField('timezone', inferred);
              }}
              error={errors.district}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 items-end gap-3.5">
            <Input
              label="Official Website (Optional)"
              type="url"
              icon={Globe}
              placeholder="https://www.college.edu"
              value={form.website}
              onChange={(e) => updateField('website', e.target.value)}
              error={errors.website}
            />
            <Input
              label="Proof ID / Registration Number"
              icon={ShieldCheck}
              placeholder="AISHE / CIN / Reg. No."
              value={form.registration_number}
              onChange={(e) => updateField('registration_number', e.target.value)}
              error={errors.registration_number}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1">
              Supporting Organization Proof Document <span className="text-rose-600" aria-hidden="true">*</span>
            </label>
            <div className="rounded-xl border border-dashed border-[#cbd5f5] bg-[#F8FAFF] p-3">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <FileCheck2 className="h-4 w-4 text-[#2638A8] shrink-0" />
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                  onChange={(e) => {
                    setProofFile(e.target.files?.[0] || null);
                    if (errors.proof_document) setErrors((p) => ({ ...p, proof_document: undefined }));
                  }}
                  className="text-xs w-full"
                  required
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Upload registration certificate, institutional authorization letter, or official ID proof (PDF, PNG, JPG, DOC, DOCX up to 10 MB).
              </p>
            </div>
            {errors.proof_document && (
              <p className="mt-1 text-xs text-rose-600">{errors.proof_document}</p>
            )}
          </div>

          <Textarea
            label="Additional Information (Optional)"
            rows={2}
            placeholder="Expected student count, departments, or training goals"
            value={form.additional_info}
            onChange={(e) => updateField('additional_info', e.target.value)}
          />

          <Button type="submit" loading={submitting} className="w-full py-3">
            Submit Organization Registration for Verification
          </Button>
        </form>
      </div>
    </AuthSplitLayout>
  );
}
