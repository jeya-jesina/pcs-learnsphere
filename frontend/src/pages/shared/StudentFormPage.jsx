import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Save, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';
import {
  PHONE_INPUT_ATTRS,
  extractApiFieldErrors,
  normalizeStoredIndianPhone,
  sanitizePhoneInput,
  validateEmail,
  validateIndianPhone,
} from '../../utils/validation';

const EMPTY_FORM = {
  name: '',
  college_name: '',
  email: '',
  phone: '',
  degree: '',
  course_id: '',
  purpose_of_joining: '',
  job_title: 'Learner',
};

export function StudentFormPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { userId } = useParams();
  const isEdit = Boolean(userId);
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';
  const listPath = `${basePath}/students`;
  const editReturnPath = location.state?.returnTo || `${basePath}/students/${userId}`;

  const [existingStudent, setExistingStudent] = useState(null);
  const [courses, setCourses] = useState([]);
  const [form, setForm] = useState(() => ({
    ...EMPTY_FORM,
    purpose_of_joining: isSuperAdmin ? '' : 'Internship',
  }));
  const [formErrors, setFormErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const isEditingOrgStudent = Boolean(
    isSuperAdmin && existingStudent && existingStudent.company?.company_type === 'organization'
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const courseParams = isSuperAdmin ? undefined : { catalog: 1 };
      const requests = [api.get('/courses', courseParams ? { params: courseParams } : undefined)];
      if (isEdit) {
        requests.push(api.get(`${baseApi}/users/${userId}`));
      }

      const [courseRes, userRes] = await Promise.all(requests);
      const courseList = courseRes.data?.courses || [];
      setCourses(courseList);

      if (isEdit) {
        const target = userRes?.data?.user;
        if (!target) {
          setError('Student not found.');
          return;
        }
        setExistingStudent(target);
        setForm({
          name: target.name || '',
          college_name: target.college_name || '',
          email: target.email || '',
          phone: normalizeStoredIndianPhone(target.phone || ''),
          degree: target.degree || '',
          course_id: String(target.course_id || courseList[0]?.id || ''),
          purpose_of_joining: target.purpose_of_joining || (isSuperAdmin ? '' : 'Internship'),
          job_title: target.job_title || 'Learner',
        });
      } else {
        setForm((prev) => ({
          ...prev,
          course_id: !prev.course_id && courseList.length ? String(courseList[0].id) : prev.course_id,
        }));
      }
    } catch (err) {
      const msg = getApiErrorMessage(err, isEdit ? 'Failed to load student details.' : 'Failed to load courses.');
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseApi, isEdit, isSuperAdmin, userId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (formErrors[key]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const validateForm = () => {
    const errors = {};
    const name = form.name.trim();
    const collegeName = form.college_name.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();
    const degree = form.degree.trim();

    if (!name) errors.name = 'Student name is required.';
    else if (name.length < 2) errors.name = 'Student name must be at least 2 characters.';

    if (!collegeName) errors.college_name = 'College name is required.';
    else if (collegeName.length < 2) errors.college_name = 'College name must be at least 2 characters.';

    if (!isEditingOrgStudent) {
      const emailErr = validateEmail(email, { required: true });
      if (emailErr) errors.email = emailErr;

      const phoneErr = validateIndianPhone(phone, { required: true });
      if (phoneErr) errors.phone = phoneErr;
    }

    if (!degree) errors.degree = 'Degree is required.';
    if (!form.course_id && !isEdit) errors.course_id = 'Course selection is required.';

    if (!['Internship', 'Project', 'Course'].includes(form.purpose_of_joining)) {
      errors.purpose_of_joining = 'Please select a valid purpose of joining.';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!validateForm()) return;

    setFormErrors({});
    setSaving(true);
    try {
      const payload = {
        role: 'student',
        name: form.name.trim(),
        college_name: form.college_name.trim(),
        degree: form.degree.trim(),
        purpose_of_joining: form.purpose_of_joining,
        ...(isSuperAdmin ? { job_title: form.job_title } : {}),
      };
      if (form.course_id) payload.course_id = Number(form.course_id);
      if (!isEditingOrgStudent) {
        payload.email = form.email.trim();
        payload.phone = form.phone.trim();
      }
      if (isSuperAdmin && !isEdit) {
        payload.management_type = 'super_admin_managed';
      }

      if (isEdit) {
        const { data } = await api.put(`${baseApi}/users/${userId}`, payload);
        toast.success(data.message);
        navigate(editReturnPath);
        return;
      }

      const { data } = await api.post(`${baseApi}/users`, payload);
      if (data.email_delivery?.sent) {
        toast.success(data.message);
        navigate(listPath);
      } else {
        toast.error(data.message);
        navigate(listPath, {
          state: {
            emailAlert: {
              name: data.user?.name,
              userCode: data.user?.user_code,
              email: data.user?.email,
              error: data.email_delivery?.message,
              emailLogId: data.email_delivery?.email_log?.id,
            },
          },
        });
      }
    } catch (err) {
      const mapped = extractApiFieldErrors(err);
      if (Object.keys(mapped).length > 0) {
        setFormErrors((prev) => ({ ...prev, ...mapped }));
      }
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
        breadcrumbs={[
          { label: 'Dashboard', to: `${basePath}/dashboard` },
          { label: 'Student Management', to: listPath },
          { label: isEdit ? `Edit ${existingStudent?.name || 'Student'}` : 'Add New Student' },
        ]}
        title={isEdit ? `Edit Student — ${existingStudent?.name || ''}` : 'Add New Student'}
        subtitle={
          isEdit
            ? `Student ID: ${existingStudent?.user_code || ''}`
            : isSuperAdmin
            ? 'Creates a PCS Super Admin student, auto-generates Student ID, and emails login credentials.'
            : 'Generates a unique Student ID, sends setup instructions by email, and queues student for Super Admin batch allocation.'
        }
        actions={
          <Link to={isEdit ? editReturnPath : listPath}>
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" /> {isEdit ? 'Back to Details' : 'Back to Students'}
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        <Card className="p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-[#11156B]">Student Details</h2>
            <p className="text-xs text-slate-500">
              Basic contact information, academic background, and purpose of joining.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Student Name"
              placeholder="e.g., Aarav Krishnan"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              error={formErrors.name}
              required
            />
            <Input
              label="College Name"
              placeholder="e.g., Anna University"
              value={form.college_name}
              onChange={(e) => updateField('college_name', e.target.value)}
              error={formErrors.college_name}
              required
            />
            <Input
              label="Email Address"
              type="email"
              placeholder={isEditingOrgStudent ? 'Organization Private' : 'student@college.edu'}
              value={form.email}
              onChange={(e) => updateField('email', e.target.value)}
              error={formErrors.email}
              disabled={isEditingOrgStudent}
              required={!isEditingOrgStudent}
            />
            <Input
              label="Phone Number"
              {...PHONE_INPUT_ATTRS}
              placeholder={isEditingOrgStudent ? 'Organization Private' : PHONE_INPUT_ATTRS.placeholder}
              value={form.phone}
              onChange={(e) => {
                const { value, error: phoneErr } = sanitizePhoneInput(e.target.value);
                setForm((prev) => ({ ...prev, phone: value }));
                setFormErrors((prev) => ({ ...prev, phone: phoneErr }));
              }}
              onBlur={() => {
                if (!isEditingOrgStudent) {
                  setFormErrors((prev) => ({ ...prev, phone: validateIndianPhone(form.phone, { required: true }) }));
                }
              }}
              error={formErrors.phone}
              disabled={isEditingOrgStudent}
              required={!isEditingOrgStudent}
            />
            <div>
              <Input
                label="Degree"
                list="student-degree-options"
                placeholder="e.g., B.E. CSE / B.Tech IT / MCA"
                value={form.degree}
                onChange={(e) => updateField('degree', e.target.value)}
                error={formErrors.degree}
                required
              />
              <datalist id="student-degree-options">
                <option value="B.E." />
                <option value="B.Tech" />
                <option value="B.Sc" />
                <option value="BCA" />
                <option value="MCA" />
                <option value="M.Sc" />
                <option value="M.E." />
                <option value="M.Tech" />
                <option value="MBA" />
              </datalist>
            </div>
            <Select
              label="Purpose of Joining"
              value={form.purpose_of_joining}
              onChange={(e) => updateField('purpose_of_joining', e.target.value)}
              error={formErrors.purpose_of_joining}
              required
            >
              <option value="">Select purpose...</option>
              <option value="Internship">Internship</option>
              <option value="Project">Project</option>
              <option value="Course">Course</option>
            </Select>
          </div>
        </Card>

        <Card className="p-6 space-y-5">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-[#2638A8]" />
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Course Enrollment</h2>
              <p className="text-xs text-slate-500">
                Assign the student to a published course. Student ID and login credentials will be generated on creation.
              </p>
            </div>
          </div>

          <Select
            label="Course Details"
            value={form.course_id}
            onChange={(e) => updateField('course_id', e.target.value)}
            error={formErrors.course_id}
            required={!isEdit}
          >
            <option value="">Select Course...</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} {c.course_code ? `(${c.course_code})` : ''}
              </option>
            ))}
          </Select>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link to={isEdit ? editReturnPath : listPath}>
            <Button type="button" variant="outline" disabled={saving}>Cancel</Button>
          </Link>
          <Button type="submit" loading={saving}>
            {isEdit ? <Save className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {isEdit
              ? 'Save Student Changes'
              : isSuperAdmin
              ? 'Create Student & Email ID'
              : 'Create Student & Email Credentials'}
          </Button>
        </div>
      </form>
    </div>
  );
}
