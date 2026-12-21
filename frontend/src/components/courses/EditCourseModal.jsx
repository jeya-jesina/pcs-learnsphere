import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  Layers,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../ui/Button';
import { Input, Select, Textarea } from '../ui/Input';
import { Modal } from '../ui/Modal';
import api from '../../services/api';
import { createEmptyDayRow, createRowUid } from '../../utils/coursePlanParser';
import { getApiErrorMessage } from '../../utils/formatters';

function mapCourseToEditState(course) {
  const rawModules = Array.isArray(course?.modules) ? course.modules : [];
  const mappedModules =
    rawModules.length > 0
      ? rawModules.map((mod, mIdx) => {
          const fallbackDesc =
            rawModules.length === 1 && mIdx === 0 ? (course?.description || '') : '';
          const lessons = (mod.lessons || []).map((l, lIdx) => ({
            id: l.id,
            uid: `edit-lesson-${l.id}`,
            day_number: l.day_number ? String(l.day_number) : String(lIdx + 1),
            topic: l.title || '',
            notes_content: l.notes_content || l.content || '',
            duration_minutes: l.duration_minutes ? String(l.duration_minutes) : '60',
          }));

          return {
            id: mod.id,
            uid: `edit-mod-${mod.id}`,
            title: mod.title || '',
            description: mod.description ?? fallbackDesc,
            daily_plan: lessons,
          };
        })
      : [
          {
            id: null,
            uid: createRowUid(),
            title: course?.title || '',
            description: course?.description || '',
            daily_plan: [],
          },
        ];

  return {
    title: course?.title || '',
    status: course?.status || 'published',
    thumbnail: null,
    modules: mappedModules,
  };
}

export function EditCourseModal({ open, courseId, onClose, onSaved }) {
  const [loadedKey, setLoadedKey] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [courseTitle, setCourseTitle] = useState('');
  const [courseStatus, setCourseStatus] = useState('published');
  const [thumbnail, setThumbnail] = useState(null);
  const [modules, setModules] = useState([]);
  const [activeModuleUid, setActiveModuleUid] = useState('');
  const [errors, setErrors] = useState({});

  const requestKey = open && courseId ? `${courseId}` : null;
  const loading = Boolean(requestKey) && loadedKey !== requestKey && !loadError;

  useEffect(() => {
    if (!requestKey) return undefined;
    let active = true;

    api
      .get(`/courses/${requestKey}`)
      .then((res) => {
        if (!active) return;
        const mapped = mapCourseToEditState(res.data?.course);
        setCourseTitle(mapped.title);
        setCourseStatus(mapped.status);
        setThumbnail(null);
        setModules(mapped.modules);
        setActiveModuleUid(mapped.modules[0]?.uid || '');
        setLoadError('');
        setErrors({});
        setLoadedKey(requestKey);
      })
      .catch((err) => {
        if (!active) return;
        const msg = getApiErrorMessage(err, 'Failed to load course details.');
        setLoadError(msg);
        toast.error(msg);
      });

    return () => {
      active = false;
    };
  }, [requestKey]);

  const activeModule = modules.find((m) => m.uid === activeModuleUid) || modules[0] || null;

  const clearErrorKeys = (...keys) => {
    setErrors((prev) => {
      let changed = false;
      const next = { ...prev };
      keys.forEach((key) => {
        if (key && key in next) {
          delete next[key];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  };

  const updateModuleField = (modUid, field, value) => {
    clearErrorKeys(`module_${modUid}_${field}`);
    setModules((prev) =>
      prev.map((mod) => (mod.uid === modUid ? { ...mod, [field]: value } : mod))
    );
  };

  const handleAddModule = () => {
    const uid = createRowUid();
    const newMod = {
      id: null,
      uid,
      title: '',
      description: '',
      daily_plan: [{ ...createEmptyDayRow(1), id: null }],
    };
    setModules((prev) => [...prev, newMod]);
    setActiveModuleUid(uid);
  };

  const handleRemoveModule = (modUid) => {
    if (modules.length <= 1) return;
    const idxToRemove = modules.findIndex((m) => m.uid === modUid);
    const remaining = modules.filter((m) => m.uid !== modUid);
    setModules(remaining);
    if (activeModule?.uid === modUid) {
      const fallback = remaining[Math.max(0, idxToRemove - 1)] || remaining[0];
      if (fallback) setActiveModuleUid(fallback.uid);
    }
  };

  const handleAddLessonRow = (modUid) => {
    clearErrorKeys(`module_${modUid}_rows`);
    setModules((prev) =>
      prev.map((mod) => {
        if (mod.uid !== modUid) return mod;
        const maxDay = mod.daily_plan.reduce(
          (max, r, idx) => Math.max(max, Number(r.day_number) || idx + 1),
          0
        );
        return {
          ...mod,
          daily_plan: [
            ...mod.daily_plan,
            { ...createEmptyDayRow(maxDay + 1), id: null },
          ],
        };
      })
    );
  };

  const handleUpdateLessonRow = (modUid, rowUid, field, value) => {
    clearErrorKeys(`lesson_${rowUid}_${field}`, `module_${modUid}_rows`);
    setModules((prev) =>
      prev.map((mod) => {
        if (mod.uid !== modUid) return mod;
        return {
          ...mod,
          daily_plan: mod.daily_plan.map((r) =>
            r.uid === rowUid ? { ...r, [field]: value } : r
          ),
        };
      })
    );
  };

  const handleRemoveLessonRow = (modUid, rowUid) => {
    clearErrorKeys(`lesson_${rowUid}_topic`, `lesson_${rowUid}_notes_content`, `lesson_${rowUid}_day_number`);
    setModules((prev) =>
      prev.map((mod) => {
        if (mod.uid !== modUid) return mod;
        const remaining = mod.daily_plan
          .filter((r) => r.uid !== rowUid)
          .map((r, idx) => ({ ...r, day_number: String(idx + 1) }));
        return { ...mod, daily_plan: remaining };
      })
    );
  };

  const validateForm = () => {
    const nextErrors = {};
    let firstInvalidModUid = null;
    let firstToast = '';

    if (!String(courseTitle || '').trim()) {
      nextErrors.courseTitle = 'Course Name is required.';
      firstToast = 'Course Name is required.';
    }

    modules.forEach((mod, mIdx) => {
      if (!String(mod.title || '').trim()) {
        nextErrors[`module_${mod.uid}_title`] = 'Module Name is required.';
        if (!firstInvalidModUid) firstInvalidModUid = mod.uid;
        if (!firstToast) firstToast = `Module ${mIdx + 1}: Module Name is required.`;
      }
      if (!String(mod.description || '').trim()) {
        nextErrors[`module_${mod.uid}_description`] = 'Module Description is required.';
        if (!firstInvalidModUid) firstInvalidModUid = mod.uid;
        if (!firstToast) firstToast = `Module ${mIdx + 1}: Module Description is required.`;
      }

      (mod.daily_plan || []).forEach((row, rIdx) => {
        const dayNum = Number(row.day_number);
        if (!Number.isInteger(dayNum) || dayNum < 1) {
          nextErrors[`lesson_${row.uid}_day_number`] = 'Valid day number is required.';
          if (!firstInvalidModUid) firstInvalidModUid = mod.uid;
          if (!firstToast) firstToast = `Lesson ${rIdx + 1}: Valid day number is required.`;
        }
        if (!String(row.topic || '').trim()) {
          nextErrors[`lesson_${row.uid}_topic`] = 'Lesson topic is required.';
          if (!firstInvalidModUid) firstInvalidModUid = mod.uid;
          if (!firstToast) firstToast = `Day ${row.day_number || rIdx + 1}: Lesson Topic / Title is required.`;
        }
        if (!String(row.notes_content || '').trim()) {
          nextErrors[`lesson_${row.uid}_notes_content`] = 'Lesson description is required.';
          if (!firstInvalidModUid) firstInvalidModUid = mod.uid;
          if (!firstToast) firstToast = `Day ${row.day_number || rIdx + 1}: Lesson Description is required.`;
        }
      });
    });

    setErrors(nextErrors);
    if (firstInvalidModUid && firstInvalidModUid !== activeModule?.uid) {
      setActiveModuleUid(firstInvalidModUid);
    }

    if (Object.keys(nextErrors).length > 0) {
      toast.error(firstToast || 'Please complete all required fields.');
      return false;
    }

    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || loading) return;
    if (!validateForm()) return;

    setSaving(true);
    try {
      const fd = new FormData();
      const cleanTitle = courseTitle.trim();
      const combinedDescription =
        modules.length === 1
          ? modules[0].description.trim()
          : modules.map((m) => `${m.title.trim()}: ${m.description.trim()}`).join('\n\n');

      fd.append('title', cleanTitle);
      fd.append('description', combinedDescription);
      fd.append('status', courseStatus);
      fd.append('sync_modules', '1');
      if (thumbnail) fd.append('thumbnail', thumbnail);

      modules.forEach((mod, mIdx) => {
        if (mod.id) fd.append(`modules[${mIdx}][id]`, String(mod.id));
        fd.append(`modules[${mIdx}][title]`, mod.title.trim());
        fd.append(`modules[${mIdx}][description]`, mod.description.trim());

        (mod.daily_plan || []).forEach((lesson, lIdx) => {
          if (lesson.id) fd.append(`modules[${mIdx}][lessons][${lIdx}][id]`, String(lesson.id));
          fd.append(`modules[${mIdx}][lessons][${lIdx}][day_number]`, String(Number(lesson.day_number) || lIdx + 1));
          fd.append(`modules[${mIdx}][lessons][${lIdx}][topic]`, lesson.topic.trim());
          fd.append(`modules[${mIdx}][lessons][${lIdx}][notes_content]`, lesson.notes_content.trim());
          fd.append(`modules[${mIdx}][lessons][${lIdx}][content]`, lesson.notes_content.trim());
          fd.append(`modules[${mIdx}][lessons][${lIdx}][duration_minutes]`, String(Math.max(1, Number(lesson.duration_minutes) || 60)));
        });
      });

      const res = await api.post(`/courses/${courseId}`, fd);
      toast.success(`Course "${cleanTitle}" updated successfully.`);
      onSaved?.(res.data?.course);
      setLoadedKey(null);
      setLoadError('');
      setErrors({});
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update course.'));
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (saving) return;
    setLoadedKey(null);
    setLoadError('');
    setErrors({});
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Edit Course"
      subtitle="Update course information, module details, and daily lessons."
      maxWidth="max-w-4xl"
      scrollBody={false}
    >
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-[#2638A8]" />
          <span>Loading course details...</span>
        </div>
      ) : loadError ? (
        <div className="space-y-4 py-4">
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <div className="flex justify-end">
            <Button variant="outline" onClick={onClose}>Close</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-1 min-h-0 flex-col gap-4">
          <div className="flex-1 min-h-0 space-y-5 overflow-y-auto pr-1">
            {/* Course Details */}
            <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/60 p-4 space-y-4">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#2638A8]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#11156B]">
                  Course Information
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div className="sm:col-span-2">
                  <Input
                    label="Course Name"
                    placeholder="Enter course name"
                    value={courseTitle}
                    onChange={(e) => {
                      clearErrorKeys('courseTitle');
                      setCourseTitle(e.target.value);
                    }}
                    error={errors.courseTitle}
                    required
                  />
                </div>
                <Select
                  label="Status"
                  value={courseStatus}
                  onChange={(e) => setCourseStatus(e.target.value)}
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </Select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#171A35] mb-1">
                  Course Thumbnail (Optional)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => setThumbnail(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8]"
                />
              </div>
            </div>

            {/* Module & Daily Lessons */}
            {activeModule && (
              <div className="rounded-xl border border-[#E2E7FB] bg-white p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#2638A8]" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#11156B]">
                      Modules &amp; Daily Lessons
                    </h4>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={handleAddModule}>
                    <Plus className="h-3.5 w-3.5" /> Add Module
                  </Button>
                </div>

                {modules.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-2">
                    {modules.map((mod, idx) => {
                      const isActive = mod.uid === activeModule.uid;
                      return (
                        <div
                          key={mod.uid}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                            isActive
                              ? 'border-[#2638A8] bg-[#2638A8] text-white'
                              : 'border-[#E2E7FB] bg-white text-[#171A35] hover:border-[#4F6BED]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveModuleUid(mod.uid)}
                            className="cursor-pointer py-0.5"
                          >
                            Module {idx + 1}{mod.title.trim() ? `: ${mod.title.trim()}` : ''} ({mod.daily_plan.length}d)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveModule(mod.uid)}
                            className={`rounded-full p-0.5 cursor-pointer ${
                              isActive ? 'text-white/80 hover:bg-white/20' : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                            }`}
                            aria-label={`Remove Module ${idx + 1}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-3">
                  <Input
                    label="Module Name"
                    placeholder="Enter module name"
                    value={activeModule.title}
                    onChange={(e) => updateModuleField(activeModule.uid, 'title', e.target.value)}
                    error={errors[`module_${activeModule.uid}_title`]}
                    required
                  />
                  <Textarea
                    label="Module Description"
                    rows={2}
                    placeholder="Enter module description"
                    value={activeModule.description}
                    onChange={(e) => updateModuleField(activeModule.uid, 'description', e.target.value)}
                    error={errors[`module_${activeModule.uid}_description`]}
                    required
                  />
                </div>

                <div className="border-t border-[#EDF1FE] pt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#11156B]">
                      <CalendarDays className="h-4 w-4 text-[#2638A8]" />
                      Daily Lesson Plan ({activeModule.daily_plan.length}{' '}
                      {activeModule.daily_plan.length === 1 ? 'Day' : 'Days'})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleAddLessonRow(activeModule.uid)}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Lesson
                    </Button>
                  </div>

                  {activeModule.daily_plan.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#C7D2FE] bg-[#F8FAFF] p-4 text-center text-xs text-slate-500">
                      No lessons in this module yet. Click &ldquo;Add Lesson&rdquo; to add one.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {activeModule.daily_plan.map((row, rIdx) => (
                        <div
                          key={row.uid}
                          className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/70 p-3.5 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center rounded-md bg-[#2638A8] px-2 py-0.5 text-[11px] font-bold text-white">
                              Day {row.day_number || rIdx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveLessonRow(activeModule.uid, row.uid)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                              title="Remove lesson"
                              aria-label={`Remove Day ${row.day_number || rIdx + 1}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                            <div className="sm:col-span-2">
                              <Input
                                label="Day #"
                                type="number"
                                min="1"
                                placeholder="e.g. 1"
                                value={row.day_number}
                                onChange={(e) =>
                                  handleUpdateLessonRow(activeModule.uid, row.uid, 'day_number', e.target.value)
                                }
                                error={errors[`lesson_${row.uid}_day_number`]}
                                required
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <Input
                                label="Lesson Topic / Title"
                                placeholder="Enter lesson title"
                                value={row.topic}
                                onChange={(e) =>
                                  handleUpdateLessonRow(activeModule.uid, row.uid, 'topic', e.target.value)
                                }
                                error={errors[`lesson_${row.uid}_topic`]}
                                required
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <Textarea
                                label="Lesson Description"
                                rows={1}
                                placeholder="Enter lesson description"
                                className="min-h-[42px] resize-y"
                                value={row.notes_content}
                                onChange={(e) =>
                                  handleUpdateLessonRow(activeModule.uid, row.uid, 'notes_content', e.target.value)
                                }
                                error={errors[`lesson_${row.uid}_notes_content`]}
                                required
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <Input
                                label="Mins"
                                type="number"
                                min="1"
                                placeholder="e.g. 60"
                                value={row.duration_minutes}
                                onChange={(e) =>
                                  handleUpdateLessonRow(activeModule.uid, row.uid, 'duration_minutes', e.target.value)
                                }
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#EDF1FE] pt-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={saving}>
              Save Course
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
