import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

function AllocateTrainerForm({ trainer, onClose, onAllocated, onEmailFailed }) {
  const [courses, setCourses] = useState([]);
  const [selectedCourseIds, setSelectedCourseIds] = useState([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get('/courses')
      .then((res) => {
        if (active) setCourses(res.data.courses || []);
      })
      .catch(() => {
        if (active) setCourses([]);
      })
      .finally(() => {
        if (active) setLoadingCourses(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleCourse = (courseId) => {
    const id = Number(courseId);
    setSelectedCourseIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = selectedCourseIds.length > 0 ? { eligible_course_ids: selectedCourseIds } : {};
      const { data } = await api.post(`/super-admin/users/${trainer.id}/allocate-trainer`, payload);
      if (data.email_delivery?.sent) {
        toast.success(data.message);
      } else {
        toast.error(data.message);
        onEmailFailed?.({
          name: data.user?.name || trainer.name,
          userCode: data.user?.user_code || trainer.user_code,
          email: data.user?.email || trainer.email,
          error: data.email_delivery?.message,
          emailLogId: data.email_delivery?.email_log?.id,
        });
      }
      onAllocated?.(data.user);
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to allocate trainer.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleConfirm} className="space-y-4">
      <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3.5 text-xs space-y-1">
        <p className="font-bold text-[#11156B]">{trainer.name}</p>
        <p className="font-mono text-[#2638A8]">{trainer.user_code}</p>
        <p className="text-slate-600">{trainer.email}{trainer.expertise ? ` · ${trainer.expertise}` : ''}</p>
      </div>

      <p className="text-xs text-slate-600">
        Allocating this person as a Trainer activates their account and immediately sends their Trainer ID, login password, and portal notification to{' '}
        <span className="font-semibold text-[#11156B]">{trainer.email}</span>.
      </p>

      <div>
        <label className="block text-xs font-semibold text-[#171A35] mb-1.5">
          Map Eligible Courses (Optional)
        </label>
        <div className="max-h-40 overflow-y-auto rounded-xl border border-[#E2E7FB] bg-white p-2.5 space-y-1.5">
          {loadingCourses ? (
            <p className="text-xs text-slate-400">Loading courses...</p>
          ) : courses.length === 0 ? (
            <p className="text-xs text-slate-400">No courses available to map yet.</p>
          ) : (
            courses.map((course) => (
              <label key={course.id} className="flex items-center gap-2 text-xs text-[#171A35] cursor-pointer rounded-lg px-2 py-1 hover:bg-[#F8FAFF]">
                <input
                  type="checkbox"
                  checked={selectedCourseIds.includes(Number(course.id))}
                  onChange={() => toggleCourse(course.id)}
                />
                <span className="font-medium truncate">{course.title}</span>
              </label>
            ))
          )}
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting}>
          <Send className="h-3.5 w-3.5" />
          Allocate & Send Credentials
        </Button>
      </div>
    </form>
  );
}

export function AllocateTrainerModal({ trainer, onClose, onAllocated, onEmailFailed }) {
  return (
    <Modal
      open={Boolean(trainer)}
      onClose={onClose}
      title="Allocate as Trainer"
      subtitle="Confirm trainer role assignment and send portal credentials."
      maxWidth="max-w-lg"
    >
      {trainer && (
        <AllocateTrainerForm
          trainer={trainer}
          onClose={onClose}
          onAllocated={onAllocated}
          onEmailFailed={onEmailFailed}
        />
      )}
    </Modal>
  );
}
