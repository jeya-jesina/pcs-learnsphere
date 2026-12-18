import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import {
  createEmptyDayRow,
  createRowUid,
  downloadSampleCoursePlanExcel,
  parseCoursePlanFile,
  renumberDailyPlan,
} from '../../utils/coursePlanParser';
import { getApiErrorMessage } from '../../utils/formatters';

function createInitialModule(title = '', description = '', withInitialDay = true) {
  return {
    uid: createRowUid(),
    title,
    description,
    daily_plan: withInitialDay ? [createEmptyDayRow(1)] : [],
  };
}

function normalizeRowSignature(row) {
  const topic = String(row.topic || '').trim().toLowerCase();
  const desc = String(row.notes_content || '').trim().toLowerCase();
  return `${topic}::${desc}`;
}

function countValidLessons(modules) {
  return (modules || []).reduce(
    (sum, mod) => sum + (mod.daily_plan || []).filter((r) => String(r.topic || '').trim() !== '').length,
    0
  );
}

export function CourseCreatePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reduced = useReducedMotion();
  const preselectedCategoryId = searchParams.get('categoryId') || '';

  const [initialModule] = useState(() => createInitialModule());
  const [courseName, setCourseName] = useState('');
  const [modules, setModules] = useState(() => [initialModule]);
  const [targetModuleUid, setTargetModuleUid] = useState(() => initialModule.uid);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [importMeta, setImportMeta] = useState(null);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef(null);

  const targetModule = modules.find((m) => m.uid === targetModuleUid) || modules[0];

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
    const newMod = createInitialModule('', '', false);
    setModules((prev) => [...prev, newMod]);
    setTargetModuleUid(newMod.uid);
  };

  const handleRemoveModule = (modUid) => {
    if (modules.length <= 1) return;
    const idxToRemove = modules.findIndex((m) => m.uid === modUid);
    const remaining = modules.filter((m) => m.uid !== modUid);
    const removedMod = modules[idxToRemove];
    const fallbackMod = remaining[Math.max(0, idxToRemove - 1)] || remaining[0];

    // Preserve any days from the removed module by moving them into fallbackMod if fallbackMod exists
    if (removedMod?.daily_plan?.length && fallbackMod) {
      setModules(
        remaining.map((m) =>
          m.uid === fallbackMod.uid
            ? { ...m, daily_plan: renumberDailyPlan([...m.daily_plan, ...removedMod.daily_plan]) }
            : m
        )
      );
    } else {
      setModules(remaining);
    }

    if (targetModule?.uid === modUid && fallbackMod) {
      setTargetModuleUid(fallbackMod.uid);
    }

    if (removedMod) {
      const keysToClear = [
        `module_${modUid}_title`,
        `module_${modUid}_description`,
      ];
      clearErrorKeys(...keysToClear);
    }
  };

  const handleMoveRowToModule = (fromModUid, toModUid, rowUid) => {
    if (!fromModUid || !toModUid || fromModUid === toModUid) return;
    setModules((prev) => {
      let movedRow = null;
      const withoutRow = prev.map((mod) => {
        if (mod.uid !== fromModUid) return mod;
        const found = mod.daily_plan.find((r) => r.uid === rowUid);
        if (found) movedRow = found;
        return {
          ...mod,
          daily_plan: renumberDailyPlan(mod.daily_plan.filter((r) => r.uid !== rowUid)),
        };
      });
      if (!movedRow) return prev;
      return withoutRow.map((mod) =>
        mod.uid === toModUid
          ? { ...mod, daily_plan: renumberDailyPlan([...mod.daily_plan, movedRow]) }
          : mod
      );
    });
  };

  const handleAddRow = (modUid) => {
    const resolvedUid = modUid || targetModule?.uid || modules[0]?.uid;
    clearErrorKeys('daily_plan_empty');
    setModules((prev) =>
      prev.map((mod) => {
        if (mod.uid !== resolvedUid) return mod;
        const nextPlan = renumberDailyPlan([
          ...mod.daily_plan,
          createEmptyDayRow(mod.daily_plan.length + 1),
        ]);
        return { ...mod, daily_plan: nextPlan };
      })
    );
  };

  const handleUpdateRow = (modUid, rowUid, field, value) => {
    clearErrorKeys(`lesson_${rowUid}_${field}`, 'daily_plan_empty');
    setModules((prev) =>
      prev.map((mod) => {
        if (mod.uid !== modUid) return mod;
        return {
          ...mod,
          daily_plan: mod.daily_plan.map((row) =>
            row.uid === rowUid ? { ...row, [field]: value } : row
          ),
        };
      })
    );
  };

  const handleRemoveRow = (modUid, rowUid) => {
    clearErrorKeys(`lesson_${rowUid}_topic`, `lesson_${rowUid}_notes_content`);
    setModules((prev) =>
      prev.map((mod) => {
        if (mod.uid !== modUid) return mod;
        const filtered = mod.daily_plan.filter((row) => row.uid !== rowUid);
        return { ...mod, daily_plan: renumberDailyPlan(filtered) };
      })
    );
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError('');
    try {
      const existingNames = modules.map((m) => m.title.trim()).filter(Boolean);
      const activeName = targetModule?.title?.trim() || existingNames[0] || '';
      const splits = await parseCoursePlanFile(file, existingNames, activeName);

      let skippedDuplicates = 0;
      let addedCount = 0;

      const nextModules = modules.map((m) => ({
        ...m,
        daily_plan: [...m.daily_plan],
      }));

      const isSingleGenericSplit =
        splits.length === 1 &&
        (splits[0].moduleName === 'General' ||
          (activeName && splits[0].moduleName.toLowerCase() === activeName.toLowerCase()));

      const mapImportedLessons = (lessons) =>
        lessons.map((l, idx) => ({
          uid: l.uid || createRowUid(),
          day_number: String(idx + 1),
          topic: String(l.topic || '').trim(),
          notes_content: String(l.notes_content || l.subtopics_text || '').trim(),
          subtopics_text: String(l.subtopics_text || '').trim(),
          duration_minutes: String(l.duration_minutes || '60'),
        }));

      const mergePlanForModule = (currentPlan, importedRows) => {
        const nonBlankExisting = currentPlan.filter(
          (r) => String(r.topic || '').trim() !== '' || String(r.notes_content || '').trim() !== ''
        );
        const seen = new Set(nonBlankExisting.map(normalizeRowSignature));
        const uniqueIncoming = [];

        importedRows.forEach((row) => {
          const sig = normalizeRowSignature(row);
          if (seen.has(sig)) {
            skippedDuplicates += 1;
          } else {
            seen.add(sig);
            uniqueIncoming.push(row);
          }
        });

        addedCount += uniqueIncoming.length;
        return renumberDailyPlan([...nonBlankExisting, ...uniqueIncoming]);
      };

      if (isSingleGenericSplit) {
        const importedRows = mapImportedLessons(splits[0].lessons);
        const targetMod =
          nextModules.find((m) => m.uid === targetModule?.uid) || nextModules[0];
        if (!targetMod.title.trim() && splits[0].moduleName !== 'General') {
          targetMod.title = splits[0].moduleName;
        }
        targetMod.daily_plan = mergePlanForModule(targetMod.daily_plan, importedRows);
      } else {
        splits.forEach(({ moduleName, lessons }) => {
          const cleanModName = String(moduleName || '').trim();
          const importedRows = mapImportedLessons(lessons);
          if (!cleanModName || importedRows.length === 0) return;

          const existingIdx = nextModules.findIndex(
            (m) => m.title.trim().toLowerCase() === cleanModName.toLowerCase()
          );

          if (existingIdx !== -1) {
            nextModules[existingIdx] = {
              ...nextModules[existingIdx],
              daily_plan: mergePlanForModule(nextModules[existingIdx].daily_plan, importedRows),
            };
          } else if (
            nextModules.length === 1 &&
            !nextModules[0].title.trim() &&
            nextModules[0].daily_plan.every((r) => !r.topic.trim() && !r.notes_content.trim())
          ) {
            nextModules[0] = {
              ...nextModules[0],
              title: cleanModName,
              daily_plan: mergePlanForModule([], importedRows),
            };
          } else {
            nextModules.push({
              uid: createRowUid(),
              title: cleanModName,
              description: '',
              daily_plan: mergePlanForModule([], importedRows),
            });
          }
        });
      }

      const calculatedTotalDays = countValidLessons(nextModules);
      setModules(nextModules);
      setErrors({});
      setImportMeta({
        fileName: file.name,
        totalDays: calculatedTotalDays,
        importedCount: addedCount,
        skippedDuplicates,
      });

      if (addedCount === 0 && skippedDuplicates > 0) {
        toast('All rows from this file are already present (duplicates skipped).');
      } else if (skippedDuplicates > 0) {
        toast.success(
          `Imported ${addedCount} lesson(s) (${skippedDuplicates} duplicate row(s) skipped). Total Course Days: ${calculatedTotalDays}.`
        );
      } else {
        toast.success(
          `Imported ${addedCount} lesson(s) from ${file.name}. Total Course Days: ${calculatedTotalDays}.`
        );
      }
    } catch (err) {
      const msg = err?.message || 'Unable to parse the uploaded Excel/CSV file.';
      setImportError(msg);
      toast.error(msg);
    }
  };

  const validateForm = () => {
    const nextErrors = {};
    let firstToastMessage = '';

    if (!String(courseName || '').trim()) {
      nextErrors.courseName = 'Course Name is required.';
      firstToastMessage = firstToastMessage || 'Please enter a Course Name.';
    }

    modules.forEach((mod, mIdx) => {
      const modTitle = String(mod.title || '').trim();
      const modDesc = String(mod.description || '').trim();

      if (!modTitle) {
        nextErrors[`module_${mod.uid}_title`] = 'Module Name is required.';
        if (!firstToastMessage) firstToastMessage = `Module ${mIdx + 1}: Module Name is required.`;
      }

      if (!modDesc) {
        nextErrors[`module_${mod.uid}_description`] = 'Module Description is required.';
        if (!firstToastMessage) firstToastMessage = `Module ${mIdx + 1}: Module Description is required.`;
      }
    });

    const allRows = modules.flatMap((mod) => mod.daily_plan || []);
    if (allRows.length === 0) {
      nextErrors.daily_plan_empty = 'At least one daily lesson row is required.';
      if (!firstToastMessage) firstToastMessage = 'Add at least one daily lesson row.';
    } else {
      allRows.forEach((row, globalIdx) => {
        const lessonTopic = String(row.topic ?? '').trim();
        const lessonDesc = String(row.notes_content ?? '').trim();

        if (!lessonTopic) {
          nextErrors[`lesson_${row.uid}_topic`] = 'Lesson topic is required.';
          if (!firstToastMessage) firstToastMessage = `Day ${globalIdx + 1}: Lesson Topic / Title is required.`;
        }
        if (!lessonDesc) {
          nextErrors[`lesson_${row.uid}_notes_content`] = 'Lesson description is required.';
          if (!firstToastMessage) firstToastMessage = `Day ${globalIdx + 1}: Lesson Description is required.`;
        }
      });
    }

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      toast.error(firstToastMessage || 'Please complete all required fields.');
      return false;
    }

    return true;
  };

  const saveCourse = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!validateForm()) return;

    setSaving(true);
    try {
      const fd = new FormData();
      const cleanCourseName = courseName.trim();
      const combinedDescription =
        modules.length === 1
          ? modules[0].description.trim()
          : modules.map((m) => `${m.title.trim()}: ${m.description.trim()}`).join('\n\n');

      const totalDays = countValidLessons(modules);

      fd.append('title', cleanCourseName);
      fd.append('description', combinedDescription);
      if (preselectedCategoryId) {
        fd.append('category_id', preselectedCategoryId);
      }
      if (totalDays > 0) {
        fd.append('total_days', String(totalDays));
      }
      if (user?.role === 'super_admin') {
        fd.append('is_public', '1');
      }
      fd.append('requires_approval', '1');
      fd.append('feedback_enabled', '1');
      fd.append('certificate_enabled', '1');

      modules.forEach((mod, mIdx) => {
        fd.append(`modules[${mIdx}][title]`, mod.title.trim());
        fd.append(`modules[${mIdx}][description]`, mod.description.trim());

        const renumbered = renumberDailyPlan(mod.daily_plan);
        renumbered.forEach((lesson, lIdx) => {
          const topic = String(lesson.topic ?? '').trim();
          const desc = String(lesson.notes_content ?? '').trim();

          fd.append(`modules[${mIdx}][lessons][${lIdx}][day_number]`, String(lIdx + 1));
          fd.append(`modules[${mIdx}][lessons][${lIdx}][topic]`, topic);
          fd.append(`modules[${mIdx}][lessons][${lIdx}][notes_content]`, desc);
          fd.append(`modules[${mIdx}][lessons][${lIdx}][content]`, desc);
          fd.append(`modules[${mIdx}][lessons][${lIdx}][duration_minutes]`, String(lesson.duration_minutes || '60'));
          if (lesson.subtopics_text) {
            fd.append(`modules[${mIdx}][lessons][${lIdx}][subtopics_text]`, lesson.subtopics_text);
          }
        });
      });

      const res = await api.post('/courses', fd);
      const createdId = res.data?.course?.id;
      toast.success(`Course "${cleanCourseName}" created successfully.`);
      navigate(createdId ? `/super-admin/courses/${createdId}` : '/super-admin/courses');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to create course.'));
    } finally {
      setSaving(false);
    }
  };

  const flattenedDays = modules.flatMap((mod, modIdx) =>
    (mod.daily_plan || []).map((row) => ({
      mod,
      modIdx,
      row,
    }))
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* 1. Page Header – Create Course */}
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: '/super-admin/dashboard' },
          { label: 'Course Management', to: '/super-admin/courses' },
          { label: 'Create Course' },
        ]}
        title="Create Course"
        subtitle="Set up your course, module details, and daily lesson plan in one streamlined form."
        actions={
          <Link to="/super-admin/courses">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4" /> Back to Courses
            </Button>
          </Link>
        }
      />

      <form onSubmit={saveCourse} noValidate className="space-y-5">
        {/* 2. Excel Upload Section */}
        <Card className="border border-dashed border-[#C7D2FE] bg-[#F8FAFF]/80 p-5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                <FileSpreadsheet className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-sm font-bold text-[#11156B]">
                  Excel / CSV Upload (Optional)
                </h2>
                <p className="text-xs text-slate-500">
                  Supported formats: <span className="font-semibold text-[#171A35]">.xlsx, .xls, .csv</span> (columns: Day, Topic, Description — or Module, Day, Topic, Description).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" /> Upload Excel
              </Button>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  downloadSampleCoursePlanExcel(
                    modules.map((m) => m.title.trim()).filter(Boolean)
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> Download Sample Template
              </Button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.txt"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
          </div>

          {importError && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          {importMeta && !importError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D8E1FB] bg-white px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#171A35]">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                Imported from <strong className="text-[#11156B]">{importMeta.fileName}</strong>
                {importMeta.skippedDuplicates > 0
                  ? ` (${importMeta.importedCount} added, ${importMeta.skippedDuplicates} duplicate skipped)`
                  : ` (${importMeta.importedCount} row${importMeta.importedCount === 1 ? '' : 's'})`}
              </span>
              <span className="rounded-md bg-[#EEF2FF] px-2.5 py-0.5 text-xs font-bold text-[#2638A8]">
                Total Course Days: {importMeta.totalDays}
              </span>
            </div>
          )}
        </Card>

        {/* 3. Course Information */}
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3 border-b border-[#EDF1FE] pb-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">
                Course Information
              </h2>
              <p className="text-xs text-slate-500">
                Enter the main course title.
              </p>
            </div>
          </div>

          <Input
            id="course-name"
            name="course_name"
            label="Course Name"
            placeholder="e.g. Full-Stack Python Development"
            value={courseName}
            onChange={(e) => {
              clearErrorKeys('courseName');
              setCourseName(e.target.value);
            }}
            error={errors.courseName}
            required
          />
        </Card>

        {/* 4. Modules Section & 5. Add Another Module Button (Bottom Only) */}
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1FE] pb-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-[#11156B]">
                    Modules
                  </h2>
                  <span className="inline-flex items-center rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-xs font-bold text-[#2638A8]">
                    {modules.length} {modules.length === 1 ? 'Module' : 'Modules'}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Add one or more modules under this course. Existing modules remain visible below.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {modules.map((mod, mIdx) => (
              <div
                key={mod.uid}
                className="rounded-xl border border-[#E2E7FB] bg-white p-4 shadow-[0_2px_10px_-4px_rgba(17,21,107,0.06)] space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF2FF] px-2.5 py-1 text-xs font-bold text-[#11156B] border border-[#DCE3FA]">
                    <Layers className="h-3.5 w-3.5 text-[#2638A8]" />
                    Module {mIdx + 1}
                  </span>
                  {modules.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveModule(mod.uid)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title={`Remove Module ${mIdx + 1}`}
                      aria-label={`Remove Module ${mIdx + 1}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <Input
                  id={`module-title-${mod.uid}`}
                  name={`module_title_${mIdx + 1}`}
                  label="Module Name"
                  placeholder="e.g. Python Fundamentals"
                  value={mod.title}
                  onChange={(e) => updateModuleField(mod.uid, 'title', e.target.value)}
                  error={errors[`module_${mod.uid}_title`]}
                  required
                />

                <Textarea
                  id={`module-description-${mod.uid}`}
                  name={`module_description_${mIdx + 1}`}
                  label="Module Description"
                  placeholder="Describe the module scope, key skills, and learning outcomes..."
                  rows={2}
                  value={mod.description}
                  onChange={(e) => updateModuleField(mod.uid, 'description', e.target.value)}
                  error={errors[`module_${mod.uid}_description`]}
                  required
                />
              </div>
            ))}
          </div>

          {/* 5. Add Another Module button (Bottom of Modules section only) */}
          <div className="flex items-center justify-between pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleAddModule}
              className="border-[#C7D2FE] text-[#2638A8] hover:bg-[#EEF2FF]"
            >
              <Plus className="h-4 w-4" /> Add Another Module
            </Button>
            <span className="text-xs text-slate-500">
              Total: <strong className="text-[#11156B]">{modules.length}</strong>{' '}
              {modules.length === 1 ? 'module' : 'modules'}
            </span>
          </div>
        </Card>

        {/* 6. Daily Plan Section & 7. Add Another Day Button (Bottom Only) */}
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1FE] pb-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                <CalendarDays className="h-4 w-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-[#11156B]">
                    Daily Lesson Plan
                  </h2>
                  <span className="inline-flex items-center rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-xs font-bold text-[#2638A8]">
                    {flattenedDays.length}{' '}
                    {flattenedDays.length === 1 ? 'Day' : 'Days'}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Structure your day-by-day curriculum with clear topics and descriptions.
                </p>
              </div>
            </div>
          </div>

          {errors.daily_plan_empty && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errors.daily_plan_empty}</span>
            </div>
          )}

          {flattenedDays.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#C7D2FE] bg-[#F8FAFF] p-5 text-center">
              <p className="text-xs text-slate-500">
                No daily lesson rows yet. Click &ldquo;Add Another Day&rdquo; below to add a day.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <AnimatePresence initial={false}>
                {flattenedDays.map(({ mod, row }, globalIdx) => {
                  const topicError = errors[`lesson_${row.uid}_topic`];
                  const descError = errors[`lesson_${row.uid}_notes_content`];

                  return (
                    <motion.div
                      key={row.uid}
                      initial={reduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduced ? undefined : { opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      className="rounded-xl border border-[#E2E7FB] bg-white p-4 shadow-[0_2px_10px_-4px_rgba(17,21,107,0.06)] transition hover:border-[#4F6BED]/50"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded-lg bg-[#2638A8] px-2.5 py-1 text-xs font-bold tracking-wide text-white shadow-xs">
                            Day {globalIdx + 1}
                          </span>
                          {modules.length > 1 && (
                            <select
                              value={mod.uid}
                              onChange={(e) => handleMoveRowToModule(mod.uid, e.target.value, row.uid)}
                              aria-label={`Assign Day ${globalIdx + 1} to module`}
                              className="rounded-lg border border-[#DCE3FA] bg-[#F8FAFF] px-2.5 py-1 text-xs font-semibold text-[#11156B] focus:border-[#4F6BED] focus:outline-none"
                            >
                              {modules.map((m, idx) => (
                                <option key={m.uid} value={m.uid}>
                                  Module {idx + 1}{m.title.trim() ? `: ${m.title.trim()}` : ''}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(mod.uid, row.uid)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          title={`Remove Day ${globalIdx + 1}`}
                          aria-label={`Remove Day ${globalIdx + 1}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                        <div className="md:col-span-5">
                          <Input
                            id={`lesson-topic-${row.uid}`}
                            name={`lesson_topic_${globalIdx + 1}`}
                            label="Lesson Topic / Title"
                            placeholder={`e.g. ${globalIdx === 0 ? 'Introduction to Python' : 'Python Variables'}`}
                            value={row.topic}
                            onChange={(e) => handleUpdateRow(mod.uid, row.uid, 'topic', e.target.value)}
                            error={topicError}
                            required
                          />
                        </div>

                        <div className="md:col-span-7">
                          <Textarea
                            id={`lesson-desc-${row.uid}`}
                            name={`lesson_description_${globalIdx + 1}`}
                            label="Lesson Description"
                            placeholder={`e.g. ${
                              globalIdx === 0
                                ? 'Introduction to Python programming and its applications.'
                                : 'Understanding variables and data types.'
                            }`}
                            rows={1}
                            className="min-h-[42px] resize-y"
                            value={row.notes_content}
                            onChange={(e) =>
                              handleUpdateRow(mod.uid, row.uid, 'notes_content', e.target.value)
                            }
                            error={descError}
                            required
                          />
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}

          {/* 7. Add Another Day button (Bottom of Daily Plan section only) */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleAddRow(targetModule?.uid)}
                className="border-[#C7D2FE] text-[#2638A8] hover:bg-[#EEF2FF]"
              >
                <Plus className="h-4 w-4" /> Add Another Day
              </Button>
              {modules.length > 1 && (
                <select
                  value={targetModule?.uid || ''}
                  onChange={(e) => setTargetModuleUid(e.target.value)}
                  aria-label="Target module for new day"
                  className="rounded-lg border border-[#d8dff8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171A35] focus:border-[#4F6BED] focus:outline-none"
                >
                  {modules.map((m, idx) => (
                    <option key={m.uid} value={m.uid}>
                      Add to Module {idx + 1}{m.title.trim() ? `: ${m.title.trim()}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <span className="text-xs text-slate-500">
              Total: <strong className="text-[#11156B]">{flattenedDays.length}</strong>{' '}
              {flattenedDays.length === 1 ? 'day' : 'days'} (auto-numbered)
            </span>
          </div>
        </Card>

        {/* 8. Final Save / Create Course button */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <Link to="/super-admin/courses">
            <Button type="button" variant="outline" disabled={saving}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" loading={saving} disabled={saving}>
            Create Course
          </Button>
        </div>
      </form>
    </div>
  );
}
