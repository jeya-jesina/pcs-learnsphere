<?php

namespace App\Services;

use App\Models\Batch;
use App\Models\BatchNote;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\DiscussionMaterialView;
use App\Models\DiscussionMessage;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class StudyMaterialCompletionService
{
    public const SOURCE_CLASS_SESSION = 'class_session';
    public const SOURCE_STUDY_MATERIALS = 'study_materials';
    public const STUDY_MATERIALS_LABEL = 'Completed through Study Materials';

    /**
     * Candidate course IDs scoped strictly to the discussion/batch (same course or same category).
     *
     * @return Collection<int, int>
     */
    public static function scopedCourseIds(?int $courseId, ?int $batchId): Collection
    {
        $resolvedCourseId = $courseId;
        if (! $resolvedCourseId && $batchId) {
            $resolvedCourseId = Batch::whereKey($batchId)->value('course_id');
        }
        if (! $resolvedCourseId) {
            return collect();
        }

        $course = Course::select('id', 'category_id')->find($resolvedCourseId);
        if (! $course) {
            return collect([$resolvedCourseId]);
        }

        if ($course->category_id) {
            return Course::where('category_id', $course->category_id)
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->values();
        }

        return collect([(int) $course->id]);
    }

    /**
     * Strictly resolve a trainer-shared note/material to its matching curriculum lesson and class session.
     *
     * @return array{
     *   lesson: Lesson|null,
     *   live_class_id: int|null,
     *   day_number: int|null,
     *   topic: string|null,
     *   matched_by: string|null
     * }
     */
    public static function resolveLessonForSharedMaterial(
        ?CourseDiscussion $discussion,
        ?int $batchId,
        ?int $courseId,
        ?int $explicitLessonId = null,
        ?int $explicitLiveClassId = null,
        ?int $dayNumber = null,
        ?string $topic = null,
        ?string $text = null,
        ?string $attachmentName = null
    ): array {
        $batchId = $batchId ?: $discussion?->batch_id;
        $courseId = $courseId ?: $discussion?->course_id;
        $allowedCourseIds = self::scopedCourseIds($courseId, $batchId);

        if ($allowedCourseIds->isEmpty()) {
            return self::emptyResolution($dayNumber, $topic);
        }

        $lesson = null;
        $liveClassId = null;
        $matchedBy = null;

        // 1. Verify explicit live_class_id belongs to the target batch/course
        if ($explicitLiveClassId) {
            $lc = LiveClass::find($explicitLiveClassId);
            if ($lc && (! $batchId || (int) $lc->batch_id === (int) $batchId) && $allowedCourseIds->contains((int) $lc->course_id)) {
                $liveClassId = (int) $lc->id;
                if (! $explicitLessonId) {
                    $seqMeta = MeetingScheduleService::resolveBatchSessionSequenceMap([$lc])[(int) $lc->id] ?? [];
                    $resolvedId = $lc->lesson_id ?: ($seqMeta['effective_lesson_id'] ?? null);
                    if ($resolvedId) {
                        $explicitLessonId = (int) $resolvedId;
                        $matchedBy = 'live_class';
                    }
                }
            }
        }

        // 2. Verify explicit lesson_id belongs strictly to the scoped course/category
        if ($explicitLessonId) {
            $candidate = Lesson::with('course')->find($explicitLessonId);
            if ($candidate && $allowedCourseIds->contains((int) $candidate->course_id)) {
                $lesson = $candidate;
                $matchedBy = $matchedBy ?? 'explicit_lesson';
            }
        }

        // 3. Match by explicit day_number (+ optional topic disambiguation)
        if (! $lesson && $dayNumber && $dayNumber > 0) {
            $lesson = self::matchLessonByDayAndTopic($courseId, $allowedCourseIds, $dayNumber, $topic, $text, $attachmentName);
            if ($lesson) {
                $matchedBy = 'day_number';
            }
        }

        // 4. Infer structured "Day N" from topic, attachment name, or message body
        if (! $lesson) {
            $inferredDay = self::extractDayNumber($topic)
                ?? self::extractDayNumber($attachmentName)
                ?? self::extractDayNumber($text);

            if ($inferredDay) {
                $lesson = self::matchLessonByDayAndTopic($courseId, $allowedCourseIds, $inferredDay, $topic, $text, $attachmentName);
                if ($lesson) {
                    $matchedBy = 'inferred_day';
                    $dayNumber = $inferredDay;
                }
            }
        }

        // 5. Fallback: exact unambiguous lesson title match inside topic or attachment name (min 6 chars)
        if (! $lesson) {
            $titleCandidates = array_filter([trim((string) $topic), trim((string) $attachmentName)]);
            if (! empty($titleCandidates)) {
                $haystack = self::normalizeText(implode(' ', $titleCandidates));
                $primaryLessons = Lesson::with('course')
                    ->whereIn('course_id', $courseId ? [$courseId] : $allowedCourseIds->all())
                    ->get();
                if ($primaryLessons->isEmpty() && $allowedCourseIds->isNotEmpty()) {
                    $primaryLessons = Lesson::with('course')
                        ->whereIn('course_id', $allowedCourseIds->all())
                        ->get();
                }

                $matches = $primaryLessons->filter(function (Lesson $l) use ($haystack) {
                    $normTitle = self::normalizeText((string) $l->title);
                    return strlen($normTitle) >= 6 && str_contains($haystack, $normTitle);
                })->values();

                if ($matches->count() === 1) {
                    $lesson = $matches->first();
                    $matchedBy = 'exact_title';
                }
            }
        }

        // Resolve matching non-cancelled live_class_id in this batch if not already set
        if ($lesson && ! $liveClassId && $batchId) {
            $matchingLc = LiveClass::where('batch_id', $batchId)
                ->where('lesson_id', $lesson->id)
                ->whereNotIn('status', ['cancelled', 'holiday'])
                ->orderByRaw("CASE WHEN status = 'completed' THEN 0 ELSE 1 END")
                ->latest('scheduled_at')
                ->first();
            if ($matchingLc) {
                $liveClassId = (int) $matchingLc->id;
            }
        }

        return [
            'lesson' => $lesson,
            'live_class_id' => $liveClassId,
            'day_number' => $dayNumber ?: ($lesson?->day_number ? (int) $lesson->day_number : null),
            'topic' => $topic ?: $lesson?->title,
            'matched_by' => $matchedBy,
        ];
    }

    /**
     * Determine whether a discussion message represents a trainer/admin-shared learning material.
     * Regular conversation messages, polls, bot schedule replies, and student messages return false.
     */
    public static function isTrainerOrAdminSharedMaterial(DiscussionMessage $message): bool
    {
        if ($message->is_bot || $message->message_type === 'poll' || $message->trashed()) {
            return false;
        }

        $message->loadMissing('user.role');
        $sender = $message->user;
        if (! $sender || (! $sender->isTrainer() && ! $sender->isSuperAdmin())) {
            return false;
        }

        if (! empty($message->attachment_path) || ! empty($message->resource_url)) {
            return true;
        }

        if ($message->message_type === 'resource') {
            return true;
        }

        if (! empty($message->material_metadata) && is_array($message->material_metadata)) {
            return true;
        }

        return false;
    }

    /**
     * Record an actual student open/view event for a trainer-shared chatbot material and,
     * if the mapped lesson is still pending for this student, mark it completed individually.
     * Attendance records are never modified.
     *
     * @return array<string, mixed>
     */
    public static function recordViewAndMaybeComplete(User $student, DiscussionMessage $message): array
    {
        $student->loadMissing('role');
        if (! $student->isStudent()) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'not_student'];
        }

        $message->loadMissing(['discussion.batch', 'discussion.course', 'user.role', 'lesson.course', 'liveClass']);
        $discussion = $message->discussion;
        if (! $discussion) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'no_discussion'];
        }

        // Strict batch/course access and enrollment verification
        $enrollment = self::findAuthorizedStudentEnrollment($student, $discussion->batch_id, $discussion->course_id);
        if (! $enrollment) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'not_enrolled'];
        }

        if (! self::isTrainerOrAdminSharedMaterial($message)) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'not_study_material'];
        }

        $meta = is_array($message->material_metadata) ? $message->material_metadata : [];
        $resolved = self::resolveLessonForSharedMaterial(
            $discussion,
            $discussion->batch_id,
            $discussion->course_id,
            $message->lesson_id ? (int) $message->lesson_id : null,
            $message->live_class_id ? (int) $message->live_class_id : null,
            isset($meta['day_number']) ? (int) $meta['day_number'] : null,
            isset($meta['topic']) ? (string) $meta['topic'] : null,
            $message->body,
            $message->attachment_name
        );

        $lesson = $resolved['lesson'];
        if (! $lesson) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'no_lesson_match'];
        }

        // Do not complete cancelled or holiday sessions via material view.
        if (self::isLessonBlockedByCancelledSession($discussion->batch_id, $lesson->id, $resolved['live_class_id'])) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'cancelled_session'];
        }

        return DB::transaction(function () use ($student, $message, $discussion, $enrollment, $lesson, $resolved) {
            $view = DiscussionMaterialView::firstOrNew([
                'message_id' => $message->id,
                'user_id' => $student->id,
            ]);

            $now = now();
            if ($view->exists) {
                $view->view_count = ((int) $view->view_count) + 1;
                $view->last_viewed_at = $now;
            } else {
                $view->discussion_id = $discussion->id;
                $view->company_id = $enrollment->company_id;
                $view->batch_id = $discussion->batch_id;
                $view->course_id = $lesson->course_id;
                $view->lesson_id = $lesson->id;
                $view->live_class_id = $resolved['live_class_id'];
                $view->view_count = 1;
                $view->first_viewed_at = $now;
                $view->last_viewed_at = $now;
            }
            $view->save();

            // Persist resolved link on the message if missing so subsequent views are exact.
            $msgUpdates = [];
            if (! $message->lesson_id) {
                $msgUpdates['lesson_id'] = $lesson->id;
            }
            if (! $message->live_class_id && $resolved['live_class_id']) {
                $msgUpdates['live_class_id'] = $resolved['live_class_id'];
            }
            if (! empty($msgUpdates)) {
                $message->update($msgUpdates);
            }

            $result = self::completeMissedLessonForStudent($student, $lesson, $enrollment, $resolved['live_class_id']);

            return [
                'view_recorded' => true,
                'view_count' => (int) $view->view_count,
                ...$result,
            ];
        });
    }

    /**
     * Record an actual student open/view event for a BatchNote (e.g., from Live Classes Day Notes).
     * Never modifies attendance or any other student's progress.
     *
     * @return array<string, mixed>
     */
    public static function recordBatchNoteViewAndMaybeComplete(User $student, BatchNote $note): array
    {
        $student->loadMissing('role');
        if (! $student->isStudent()) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'not_student'];
        }

        $note->loadMissing(['batch', 'course', 'lesson.course', 'liveClass', 'trainer.role']);
        if (! $note->trainer || (! $note->trainer->isTrainer() && ! $note->trainer->isSuperAdmin())) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'not_study_material'];
        }

        $enrollment = self::findAuthorizedStudentEnrollment($student, $note->batch_id, $note->course_id);
        if (! $enrollment) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'not_enrolled'];
        }

        $discussion = $note->batch_id
            ? CourseDiscussion::where('batch_id', $note->batch_id)->first()
            : null;

        $resolved = self::resolveLessonForSharedMaterial(
            $discussion,
            $note->batch_id,
            $note->course_id,
            $note->lesson_id ? (int) $note->lesson_id : null,
            $note->live_class_id ? (int) $note->live_class_id : null,
            null,
            $note->title,
            $note->content,
            $note->file_name
        );

        $lesson = $resolved['lesson'];
        if (! $lesson) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'no_lesson_match'];
        }

        if (self::isLessonBlockedByCancelledSession($note->batch_id, $lesson->id, $resolved['live_class_id'])) {
            return ['view_recorded' => false, 'lesson_completed' => false, 'reason' => 'cancelled_session'];
        }

        return DB::transaction(function () use ($student, $note, $discussion, $enrollment, $lesson, $resolved) {
            // Link to existing discussion message for this file if present so view history stays unified.
            if ($discussion && $note->file_path) {
                $linkedMsg = DiscussionMessage::where('discussion_id', $discussion->id)
                    ->where('attachment_path', $note->file_path)
                    ->first();
                if ($linkedMsg) {
                    $view = DiscussionMaterialView::firstOrNew([
                        'message_id' => $linkedMsg->id,
                        'user_id' => $student->id,
                    ]);
                    $now = now();
                    if ($view->exists) {
                        $view->view_count = ((int) $view->view_count) + 1;
                        $view->last_viewed_at = $now;
                    } else {
                        $view->discussion_id = $discussion->id;
                        $view->company_id = $enrollment->company_id;
                        $view->batch_id = $note->batch_id;
                        $view->course_id = $lesson->course_id;
                        $view->lesson_id = $lesson->id;
                        $view->live_class_id = $resolved['live_class_id'];
                        $view->view_count = 1;
                        $view->first_viewed_at = $now;
                        $view->last_viewed_at = $now;
                    }
                    $view->save();
                }
            }

            $result = self::completeMissedLessonForStudent($student, $lesson, $enrollment, $resolved['live_class_id']);

            return [
                'view_recorded' => true,
                ...$result,
            ];
        });
    }

    /**
     * Mark a single lesson completed for a single student via Study Materials without
     * overwriting an existing completed record or touching attendance.
     *
     * @return array<string, mixed>
     */
    private static function completeMissedLessonForStudent(
        User $student,
        Lesson $lesson,
        Enrollment $baseEnrollment,
        ?int $liveClassId = null
    ): array {
        $targetCourse = $lesson->course ?? Course::find($lesson->course_id);
        $targetCourseId = (int) ($targetCourse?->id ?? $lesson->course_id);

        $courseEnrollment = (int) $baseEnrollment->course_id === $targetCourseId
            ? $baseEnrollment
            : (Enrollment::where('user_id', $student->id)
                ->where('course_id', $targetCourseId)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->first() ?? $baseEnrollment);

        $existing = LessonProgress::where('user_id', $student->id)
            ->where('lesson_id', $lesson->id)
            ->first();

        if ($existing && $existing->is_completed) {
            return [
                'lesson_completed' => false,
                'already_completed' => true,
                'lesson_id' => (int) $lesson->id,
                'lesson_title' => $lesson->title,
                'day_number' => $lesson->day_number,
                'completion_source' => $existing->completion_source ?: self::SOURCE_CLASS_SESSION,
                'completion_source_label' => $existing->completion_source === self::SOURCE_STUDY_MATERIALS
                    ? self::STUDY_MATERIALS_LABEL
                    : null,
                'progress_percent' => (int) ($courseEnrollment->progress_percent ?? 0),
            ];
        }

        $now = now();
        LessonProgress::updateOrCreate(
            ['user_id' => $student->id, 'lesson_id' => $lesson->id],
            [
                'company_id' => $courseEnrollment->company_id,
                'course_id' => $targetCourseId,
                'status' => 'completed',
                'is_completed' => true,
                'completion_source' => self::SOURCE_STUDY_MATERIALS,
                'started_at' => $existing?->started_at ?? $now,
                'completed_at' => $now,
                'time_spent_minutes' => $existing?->time_spent_minutes ?: (int) ($lesson->duration_minutes ?? 30),
            ]
        );

        $progressPercent = (int) ($courseEnrollment->progress_percent ?? 0);
        if ($targetCourse) {
            $certResult = CertificateService::evaluateAndIssue($student, $targetCourse, $courseEnrollment);
            $progressPercent = (int) ($certResult['progress_percent'] ?? $progressPercent);
        }

        return [
            'lesson_completed' => true,
            'already_completed' => false,
            'lesson_id' => (int) $lesson->id,
            'lesson_title' => $lesson->title,
            'day_number' => $lesson->day_number,
            'live_class_id' => $liveClassId,
            'completion_source' => self::SOURCE_STUDY_MATERIALS,
            'completion_source_label' => self::STUDY_MATERIALS_LABEL,
            'progress_percent' => $progressPercent,
        ];
    }

    private static function isLessonBlockedByCancelledSession(?int $batchId, int $lessonId, ?int $liveClassId): bool
    {
        if ($liveClassId) {
            $lc = LiveClass::select('id', 'status')->find($liveClassId);
            if ($lc && in_array($lc->status, ['cancelled', 'holiday'], true)) {
                return true;
            }
            return false;
        }

        if (! $batchId) {
            return false;
        }

        $statuses = LiveClass::where('batch_id', $batchId)
            ->where('lesson_id', $lessonId)
            ->pluck('status');

        if ($statuses->isEmpty()) {
            return false;
        }

        return $statuses->every(fn (string $status) => in_array($status, ['cancelled', 'holiday'], true));
    }

    private static function findAuthorizedStudentEnrollment(User $student, ?int $batchId, ?int $courseId): ?Enrollment
    {
        if ($batchId) {
            $batch = Batch::find($batchId);
            if (! $batch || ! TenantAccessService::canAccessBatch($student, $batch)) {
                return null;
            }

            return Enrollment::where('user_id', $student->id)
                ->where('batch_id', $batchId)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->first();
        }

        if ($courseId) {
            return Enrollment::where('user_id', $student->id)
                ->where('course_id', $courseId)
                ->whereNull('batch_id')
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->first();
        }

        return null;
    }

    /**
     * @param  Collection<int, int>  $allowedCourseIds
     */
    private static function matchLessonByDayAndTopic(
        ?int $primaryCourseId,
        Collection $allowedCourseIds,
        int $dayNumber,
        ?string $topic,
        ?string $text,
        ?string $attachmentName
    ): ?Lesson {
        $candidates = collect();
        if ($primaryCourseId) {
            $candidates = Lesson::with('course')
                ->where('course_id', $primaryCourseId)
                ->where('day_number', $dayNumber)
                ->get();
        }

        if ($candidates->isEmpty() && $allowedCourseIds->isNotEmpty()) {
            $candidates = Lesson::with('course')
                ->whereIn('course_id', $allowedCourseIds->all())
                ->where('day_number', $dayNumber)
                ->get();
        }

        if ($candidates->isEmpty()) {
            return null;
        }

        if ($candidates->count() === 1) {
            return $candidates->first();
        }

        // Multiple lessons share the same day_number: disambiguate strictly by topic/filename/text match.
        $haystack = self::normalizeText(implode(' ', array_filter([$topic, $attachmentName, $text])));
        if ($haystack === '') {
            return null;
        }

        $best = null;
        $bestScore = 0;
        foreach ($candidates as $candidate) {
            $score = self::topicOverlapScore($haystack, (string) $candidate->title);
            if ($score > $bestScore) {
                $bestScore = $score;
                $best = $candidate;
            }
        }

        return $bestScore > 0 ? $best : null;
    }

    private static function extractDayNumber(?string $value): ?int
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        if (preg_match('/\bday[\s\-_#:]*([0-9]{1,3})\b/i', $value, $matches) === 1) {
            $num = (int) $matches[1];
            return $num > 0 ? $num : null;
        }

        return null;
    }

    private static function normalizeText(string $value): string
    {
        $clean = strtolower($value);
        $clean = preg_replace('/[^a-z0-9]+/', ' ', $clean) ?? $clean;

        return trim($clean);
    }

    private static function topicOverlapScore(string $normalizedHaystack, string $lessonTitle): int
    {
        $normTitle = self::normalizeText($lessonTitle);
        if ($normTitle === '') {
            return 0;
        }
        if (str_contains($normalizedHaystack, $normTitle)) {
            return 100 + strlen($normTitle);
        }

        $tokens = array_filter(
            explode(' ', $normTitle),
            fn (string $t) => strlen($t) >= 3 && ! in_array($t, ['and', 'the', 'for', 'with', 'day', 'part', 'intro'], true)
        );
        if (empty($tokens)) {
            return 0;
        }

        $matched = 0;
        foreach ($tokens as $tok) {
            if (str_contains($normalizedHaystack, $tok)) {
                $matched++;
            }
        }

        return $matched;
    }

    /**
     * @return array{lesson: null, live_class_id: null, day_number: int|null, topic: string|null, matched_by: null}
     */
    private static function emptyResolution(?int $dayNumber, ?string $topic): array
    {
        return [
            'lesson' => null,
            'live_class_id' => null,
            'day_number' => $dayNumber,
            'topic' => $topic,
            'matched_by' => null,
        ];
    }
}
