<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\BatchNote;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\DiscussionMessage;
use App\Models\DiscussionMaterialView;
use App\Models\DiscussionPollVote;
use App\Models\DiscussionRead;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Services\ChatbotScheduleAnalyzerService;
use App\Services\ChatPiiProtectionService;
use App\Services\StudyMaterialCompletionService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class DiscussionController extends Controller
{
    public function rooms(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        if ($user->isSuperAdmin()) {
            $rooms = CourseDiscussion::with(['course:id,title,category_id', 'course.category:id,name', 'batch:id,name,batch_code,course_id'])->withCount('messages')->latest()->get();
        } elseif ($user->isOrganization()) {
            $batchIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('id');
            $courseIds = Course::where('company_id', $user->company_id)->pluck('id');

            $rooms = CourseDiscussion::with(['course:id,title,category_id', 'course.category:id,name', 'batch:id,name,batch_code,course_id'])
                ->withCount('messages')
                ->where(fn ($q) => $q->whereIn('batch_id', $batchIds)->orWhere(fn ($s) => $s->whereNull('batch_id')->whereIn('course_id', $courseIds)))
                ->latest()
                ->get();
        } elseif ($user->isTrainer()) {
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $courseIds = TenantAccessService::trainerCourseIds($user);

            $rooms = CourseDiscussion::with(['course:id,title,category_id', 'course.category:id,name', 'batch:id,name,batch_code,course_id'])
                ->withCount('messages')
                ->where(fn ($q) => $q->whereIn('batch_id', $batchIds)->orWhere(fn ($s) => $s->whereNull('batch_id')->whereIn('course_id', $courseIds)))
                ->latest()
                ->get();
        } else {
            // Strict batch chat isolation: Students only see discussions for batches they belong to
            $enrollments = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->get(['course_id', 'batch_id']);

            $batchIds = $enrollments->pluck('batch_id')->filter()->unique();
            $courseIdsWithoutBatch = $enrollments->whereNull('batch_id')->pluck('course_id')->filter()->unique();

            $rooms = CourseDiscussion::with(['course:id,title,category_id', 'course.category:id,name', 'batch:id,name,batch_code,course_id'])
                ->withCount('messages')
                ->where(function ($q) use ($batchIds, $courseIdsWithoutBatch) {
                    if ($batchIds->isNotEmpty()) {
                        $q->whereIn('batch_id', $batchIds);
                    }
                    if ($courseIdsWithoutBatch->isNotEmpty()) {
                        $q->orWhere(fn ($sub) => $sub->whereNull('batch_id')->whereIn('course_id', $courseIdsWithoutBatch));
                    }
                    if ($batchIds->isEmpty() && $courseIdsWithoutBatch->isEmpty()) {
                        $q->whereRaw('1 = 0');
                    }
                })
                ->latest()
                ->get();
        }

        $reads = DiscussionRead::where('user_id', $user->id)->get()->keyBy('discussion_id');
        $formatted = $rooms->map(function (CourseDiscussion $room) use ($reads, $user) {
            $lastReadId = $reads[$room->id]->last_read_message_id ?? 0;
            $unreadCount = DiscussionMessage::where('discussion_id', $room->id)
                ->where('id', '>', $lastReadId)
                ->count();
            $participants = $this->batchParticipants($room, $user);

            return [
                ...$room->toArray(),
                'category_name' => $room->course?->category?->name,
                'students_count' => ($user->isStudent() || $user->isTrainer()) ? null : count($participants['students']),
                'participants' => $participants,
                'unread_count' => $unreadCount,
            ];
        });

        return response()->json(['discussions' => $formatted]);
    }

    public function messages(Request $request, CourseDiscussion $discussion): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $this->canAccessDiscussion($user, $discussion)) {
            return response()->json(['message' => 'Forbidden: you do not have access to this batch discussion.'], 403);
        }

        $search = $request->string('search')->toString();
        $type = $request->string('message_type')->toString();

        $messages = DiscussionMessage::with([
            'user:id,user_code,name,role_id,company_id',
            'user.role:id,name,display_name',
            'user.company:id,company_name',
            'parent.user:id,name',
            'lesson:id,title,day_number',
            'pollVotes.user:id,name,user_code',
            'materialViews' => fn ($q) => $q->where('user_id', $user->id),
        ])
            ->where('discussion_id', $discussion->id)
            ->when($type, fn ($q) => $q->where('message_type', $type))
            ->when($search, fn ($q) => $q->where('body', 'like', "%{$search}%"))
            ->orderBy('created_at')
            ->get()
            ->map(fn (DiscussionMessage $msg) => $this->formatMessage($msg, $user));

        $lastMsgId = $messages->last()['id'] ?? null;
        if ($lastMsgId) {
            DiscussionRead::updateOrCreate(
                ['discussion_id' => $discussion->id, 'user_id' => $user->id],
                ['last_read_message_id' => $lastMsgId, 'last_read_at' => now()]
            );
        }

        $participants = $this->batchParticipants($discussion, $user);

        $availableLessons = [];
        if ($user->isTrainer() || $user->isSuperAdmin()) {
            $scopedCourseIds = StudyMaterialCompletionService::scopedCourseIds($discussion->course_id, $discussion->batch_id);
            if ($scopedCourseIds->isNotEmpty()) {
                $availableLessons = Lesson::whereIn('course_id', $scopedCourseIds->all())
                    ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                    ->orderBy('sort_order')
                    ->orderBy('id')
                    ->get(['id', 'course_id', 'title', 'day_number'])
                    ->values()
                    ->all();
            }
        }

        return response()->json([
            'discussion' => $discussion->load(['course:id,title,category_id', 'course.category:id,name', 'batch:id,name,batch_code']),
            'participants' => $participants,
            'messages' => $messages,
            'available_lessons' => $availableLessons,
        ]);
    }

    public function sendMessage(Request $request, CourseDiscussion $discussion): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $this->canAccessDiscussion($user, $discussion)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if ($discussion->is_locked && $user->isStudent()) {
            return response()->json(['message' => 'This discussion room is currently locked by a moderator.'], 403);
        }

        $data = $request->validate([
            'body' => ['required_without_all:attachment,poll_question', 'nullable', 'string', 'max:4000'],
            'message_type' => ['sometimes', Rule::in(['message', 'announcement', 'doubt', 'resource', 'poll'])],
            'parent_id' => ['nullable', 'integer', 'exists:discussion_messages,id'],
            'lesson_id' => ['nullable', 'integer', 'exists:lessons,id'],
            'live_class_id' => ['nullable', 'integer', 'exists:live_classes,id'],
            'assignment_id' => ['nullable', 'integer', 'exists:assignments,id'],
            'resource_url' => ['nullable', 'url', 'max:500'],
            'attachment' => ['nullable', 'file', 'mimes:pdf,doc,docx,ppt,pptx,txt,png,jpg,jpeg,zip,py,js,php', 'max:15360'],
            'poll_question' => ['required_if:message_type,poll', 'nullable', 'string', 'max:500'],
            'poll_options' => ['required_if:message_type,poll', 'nullable', 'array', 'min:2', 'max:6'],
            'poll_options.*' => ['required', 'string', 'max:200'],
            'day_number' => ['nullable', 'integer', 'min:1'],
            'topic' => ['nullable', 'string', 'max:255'],
        ]);

        $type = $data['message_type'] ?? 'message';
        if (in_array($type, ['announcement', 'poll'], true) && $user->isStudent()) {
            if ($type === 'poll') {
                return response()->json(['message' => 'Only Trainers or Super Admin can create polls in the batch chat.'], 403);
            }
            $type = 'message';
        }

        // Strict server-side PII protection for Students and Trainers before saving,
        // storing attachments, triggering the schedule chatbot, or sending notifications.
        if (ChatPiiProtectionService::isRestrictedForUser($user)) {
            $attachmentFilename = $request->hasFile('attachment')
                ? $request->file('attachment')->getClientOriginalName()
                : null;

            $textsToInspect = [
                $data['body'] ?? null,
                $data['resource_url'] ?? null,
                $data['poll_question'] ?? null,
                $data['topic'] ?? null,
            ];
            if (! empty($data['poll_options']) && is_array($data['poll_options'])) {
                foreach ($data['poll_options'] as $option) {
                    $textsToInspect[] = is_string($option) ? $option : null;
                }
            }

            if (
                ChatPiiProtectionService::containsAnyPii($textsToInspect)
                || ChatPiiProtectionService::containsFilenamePii($attachmentFilename)
            ) {
                Log::info('Chat PII restriction blocked a message.', [
                    'context' => 'discussion_send',
                    'user_id' => $user->id,
                    'role' => $user->role?->name,
                    'discussion_id' => $discussion->id,
                ]);

                return response()->json([
                    'message' => ChatPiiProtectionService::RESTRICTION_MESSAGE,
                    'code' => ChatPiiProtectionService::ERROR_CODE,
                ], 422);
            }
        }

        $pollData = null;
        if ($type === 'poll') {
            $options = collect($data['poll_options'] ?? [])
                ->map(fn ($text) => trim((string) $text))
                ->filter()
                ->values();
            if ($options->count() < 2) {
                return response()->json(['message' => 'Please provide at least 2 poll options.'], 422);
            }
            $pollData = [
                'question' => trim((string) $data['poll_question']),
                'day_number' => ! empty($data['day_number']) ? (int) $data['day_number'] : null,
                'topic' => ! empty($data['topic']) ? trim((string) $data['topic']) : null,
                'options' => $options->map(fn ($text, $idx) => [
                    'id' => 'opt_' . ($idx + 1),
                    'text' => $text,
                ])->all(),
            ];
        }

        $attachmentPath = null;
        $attachmentName = null;
        if ($request->hasFile('attachment')) {
            $file = $request->file('attachment');
            $attachmentPath = $file->store('discussion_attachments', 'local');
            $attachmentName = $file->getClientOriginalName();
        }

        $messageBody = $type === 'poll'
            ? $pollData['question']
            : trim((string) ($data['body'] ?? ($attachmentName ? "Shared resource: {$attachmentName}" : '')));

        $resolvedLessonId = ! empty($data['lesson_id']) ? (int) $data['lesson_id'] : null;
        $resolvedLiveClassId = ! empty($data['live_class_id']) ? (int) $data['live_class_id'] : null;
        $materialMetadata = null;

        $isMaterialMessage = $type !== 'poll'
            && ($user->isTrainer() || $user->isSuperAdmin())
            && ($attachmentPath !== null || ! empty($data['resource_url']) || $type === 'resource');

        if ($isMaterialMessage) {
            $resolvedMaterial = StudyMaterialCompletionService::resolveLessonForSharedMaterial(
                $discussion,
                $discussion->batch_id,
                $discussion->course_id,
                $resolvedLessonId,
                $resolvedLiveClassId,
                ! empty($data['day_number']) ? (int) $data['day_number'] : null,
                ! empty($data['topic']) ? trim((string) $data['topic']) : null,
                $messageBody,
                $attachmentName
            );

            $resolvedLessonId = $resolvedMaterial['lesson']?->id;
            $resolvedLiveClassId = $resolvedMaterial['live_class_id'];
            $materialMetadata = [
                'day_number' => $resolvedMaterial['day_number'],
                'topic' => $resolvedMaterial['topic'],
                'matched_by' => $resolvedMaterial['matched_by'],
            ];
        }

        $message = DiscussionMessage::create([
            'discussion_id' => $discussion->id,
            'user_id' => $user->id,
            'parent_id' => $data['parent_id'] ?? null,
            'lesson_id' => $resolvedLessonId,
            'live_class_id' => $resolvedLiveClassId,
            'assignment_id' => $data['assignment_id'] ?? null,
            'message_type' => $type,
            'body' => $messageBody,
            'resource_url' => $data['resource_url'] ?? null,
            'attachment_path' => $attachmentPath,
            'attachment_name' => $attachmentName,
            'poll_data' => $pollData,
            'material_metadata' => $materialMetadata,
            'reactions' => [],
        ]);

        DiscussionRead::updateOrCreate(
            ['discussion_id' => $discussion->id, 'user_id' => $user->id],
            ['last_read_message_id' => $message->id, 'last_read_at' => now()]
        );

        $message->load([
            'user:id,user_code,name,role_id,company_id',
            'user.role:id,name,display_name',
            'user.company:id,company_name',
            'parent.user:id,name',
            'lesson:id,title,day_number',
            'pollVotes.user:id,name,user_code',
        ]);

        $botMessageFormatted = null;
        $botMeta = [
            'schedule_updated' => false,
            'needs_clarification' => false,
        ];

        if ($type !== 'poll' && $user->isTrainer() && $discussion->batch_id && ! empty($message->body)) {
            $discussion->loadMissing('batch');
            $botResult = ChatbotScheduleAnalyzerService::handleMessage(
                $user,
                $message->body,
                $discussion->batch,
                $discussion,
                true
            );

            if (! empty($botResult['handled']) && ! empty($botResult['reply'])) {
                $botMessage = DiscussionMessage::create([
                    'discussion_id' => $discussion->id,
                    'user_id' => $user->id,
                    'parent_id' => $message->id,
                    'message_type' => 'announcement',
                    'body' => $botResult['reply'],
                    'is_bot' => true,
                    'bot_metadata' => [
                        'intent' => $botResult['intent'] ?? null,
                        'schedule_updated' => (bool) ($botResult['schedule_updated'] ?? false),
                        'needs_clarification' => (bool) ($botResult['needs_clarification'] ?? false),
                        'live_class' => $botResult['live_class'] ?? null,
                    ],
                    'reactions' => [],
                ]);

                DiscussionRead::updateOrCreate(
                    ['discussion_id' => $discussion->id, 'user_id' => $user->id],
                    ['last_read_message_id' => $botMessage->id, 'last_read_at' => now()]
                );

                $botMessage->load([
                    'user:id,user_code,name,role_id,company_id',
                    'user.role:id,name,display_name',
                    'user.company:id,company_name',
                    'parent.user:id,name',
                    'lesson:id,title,day_number',
                    'pollVotes.user:id,name,user_code',
                ]);

                $botMessageFormatted = $this->formatMessage($botMessage, $user);
                $botMeta = [
                    'schedule_updated' => (bool) ($botResult['schedule_updated'] ?? false),
                    'needs_clarification' => (bool) ($botResult['needs_clarification'] ?? false),
                    'live_class' => $botResult['live_class'] ?? null,
                ];
            }
        }

        return response()->json([
            'message' => $this->formatMessage($message, $user),
            'bot_message' => $botMessageFormatted,
            ...$botMeta,
        ], 201);
    }

    public function votePoll(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $this->canAccessDiscussion($user, $message->discussion)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }
        if ($message->message_type !== 'poll' || empty($message->poll_data['options'])) {
            return response()->json(['message' => 'This message is not an active poll.'], 422);
        }

        $data = $request->validate([
            'option_id' => ['required', 'string', 'max:60'],
        ]);

        $validIds = collect($message->poll_data['options'])->pluck('id')->all();
        if (! in_array($data['option_id'], $validIds, true)) {
            return response()->json(['message' => 'Invalid poll option selected.'], 422);
        }

        DiscussionPollVote::updateOrCreate(
            ['message_id' => $message->id, 'user_id' => $user->id],
            ['option_id' => $data['option_id']]
        );

        $fresh = $message->fresh([
            'user:id,user_code,name,role_id,company_id',
            'user.role:id,name,display_name',
            'user.company:id,company_name',
            'parent.user:id,name',
            'lesson:id,title,day_number',
            'pollVotes.user:id,name,user_code',
        ]);

        return response()->json([
            'message' => $this->formatMessage($fresh, $user),
        ]);
    }

    public function attachmentView(Request $request, DiscussionMessage $message): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $this->canAccessDiscussion($user, $message->discussion)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }
        if (! $message->attachment_path || ! Storage::disk('local')->exists($message->attachment_path)) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        $headers = [
            'Content-Disposition' => 'inline; filename="' . ($message->attachment_name ?: basename($message->attachment_path)) . '"',
            'Cache-Control' => 'private, no-store, max-age=0',
            'X-Content-Type-Options' => 'nosniff',
        ];

        if ($user->isStudent()) {
            $completion = StudyMaterialCompletionService::recordViewAndMaybeComplete($user, $message);
            $headers['X-Lesson-Completed'] = ! empty($completion['lesson_completed']) ? '1' : '0';
            if (! empty($completion['lesson_id'])) {
                $headers['X-Lesson-Id'] = (string) $completion['lesson_id'];
            }
            if (! empty($completion['day_number'])) {
                $headers['X-Lesson-Day'] = (string) $completion['day_number'];
            }
            if (isset($completion['progress_percent'])) {
                $headers['X-Course-Progress'] = (string) $completion['progress_percent'];
            }
            if (! empty($completion['completion_source'])) {
                $headers['X-Completion-Source'] = (string) $completion['completion_source'];
            }
            $headers['Access-Control-Expose-Headers'] = 'X-Lesson-Completed, X-Lesson-Id, X-Lesson-Day, X-Course-Progress, X-Completion-Source';
        }

        return response()->file(Storage::disk('local')->path($message->attachment_path), $headers);
    }

    public function recordMaterialView(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $this->canAccessDiscussion($user, $message->discussion)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $result = StudyMaterialCompletionService::recordViewAndMaybeComplete($user, $message);

        return response()->json($result);
    }

    public function editMessage(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user()->load('role');
        if ((int) $message->user_id !== (int) $user->id) {
            return response()->json(['message' => 'You can only edit your own messages.'], 403);
        }

        $data = $request->validate(['body' => ['required', 'string', 'max:4000']]);

        if (ChatPiiProtectionService::isRestrictedForUser($user) && ChatPiiProtectionService::containsPersonalInformation($data['body'])) {
            Log::info('Chat PII restriction blocked a message edit.', [
                'context' => 'discussion_edit',
                'user_id' => $user->id,
                'role' => $user->role?->name,
                'discussion_id' => $message->discussion_id,
                'message_id' => $message->id,
            ]);

            return response()->json([
                'message' => ChatPiiProtectionService::RESTRICTION_MESSAGE,
                'code' => ChatPiiProtectionService::ERROR_CODE,
            ], 422);
        }

        $message->update(['body' => $data['body'], 'edited_at' => now()]);

        return response()->json(['message' => $message->fresh(['user:id,user_code,name,role_id,company_id', 'user.role:id,name,display_name', 'user.company:id,company_name'])]);
    }

    public function deleteMessage(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user()->load('role');
        $isOwner = (int) $message->user_id === (int) $user->id;
        $isModerator = $user->isSuperAdmin() || $user->isTrainer() || $user->isOrganization();

        if (! $isOwner && ! ($isModerator && $this->canAccessDiscussion($user, $message->discussion))) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $message->delete();

        return response()->json(['message' => 'Message removed.']);
    }

    public function reactMessage(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $this->canAccessDiscussion($user, $message->discussion)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate(['emoji' => ['required', 'string', 'max:16']]);
        $reactions = $message->reactions ?? [];
        $emoji = $data['emoji'];
        $users = collect($reactions[$emoji] ?? []);

        if ($users->contains($user->id)) {
            $users = $users->reject(fn ($id) => (int) $id === (int) $user->id)->values();
        } else {
            $users->push($user->id);
        }

        if ($users->isEmpty()) {
            unset($reactions[$emoji]);
        } else {
            $reactions[$emoji] = $users->all();
        }

        $message->update(['reactions' => $reactions]);

        return response()->json(['reactions' => $reactions]);
    }

    public function togglePin(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user()->load('role');
        if ($user->isStudent() || ! $this->canAccessDiscussion($user, $message->discussion)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $message->update(['is_pinned' => ! $message->is_pinned]);

        return response()->json(['is_pinned' => $message->is_pinned]);
    }

    private function canAccessDiscussion($user, CourseDiscussion $discussion): bool
    {
        if ($user->isSuperAdmin()) {
            return true;
        }
        if ($discussion->batch_id && $discussion->batch) {
            return TenantAccessService::canAccessBatch($user, $discussion->batch);
        }
        if ($user->isStudent()) {
            return Enrollment::where('user_id', $user->id)
                ->where('course_id', $discussion->course_id)
                ->whereNull('batch_id')
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->exists();
        }

        return TenantAccessService::canAccessCourse($user, $discussion->course);
    }

    private function formatMessage(DiscussionMessage $msg, $viewer): array
    {
        $arr = $msg->toArray();
        $arr['has_attachment'] = (bool) $msg->attachment_path;
        $arr['attachment_url'] = $msg->attachment_path ? url('/api/discussion-messages/' . $msg->id . '/attachment') : null;
        $arr['is_bot'] = (bool) $msg->is_bot;
        $arr['sender_display_name'] = $msg->is_bot ? 'PCS Schedule Assistant' : $msg->user?->name;
        $arr['is_study_material'] = StudyMaterialCompletionService::isTrainerOrAdminSharedMaterial($msg);
        $myView = null;
        if ($viewer->isStudent()) {
            $myView = $msg->relationLoaded('materialViews')
                ? $msg->materialViews->firstWhere('user_id', $viewer->id)
                : DiscussionMaterialView::where('message_id', $msg->id)->where('user_id', $viewer->id)->first();
        }
        $arr['my_material_viewed'] = $myView !== null;
        unset($arr['material_views']);

        if ($msg->poll_data && is_array($msg->poll_data)) {
            $votes = $msg->relationLoaded('pollVotes') ? $msg->pollVotes : $msg->pollVotes()->with('user:id,name,user_code')->get();
            $totalVotes = $votes->count();
            $myVote = $votes->firstWhere('user_id', $viewer->id);

            $optionsWithStats = collect($msg->poll_data['options'] ?? [])->map(function ($opt) use ($votes, $totalVotes, $viewer) {
                $optVotes = $votes->where('option_id', $opt['id']);
                $count = $optVotes->count();
                return [
                    'id' => $opt['id'],
                    'text' => $opt['text'],
                    'votes_count' => $count,
                    'percentage' => $totalVotes > 0 ? (int) round(($count / $totalVotes) * 100) : 0,
                    'voters' => ($viewer->isStudent() || $viewer->isTrainer())
                        ? []
                        : $optVotes->map(fn ($v) => [
                            'id' => $v->user_id,
                            'name' => $v->user?->name,
                            'user_code' => $v->user?->user_code,
                        ])->values()->all(),
                ];
            })->all();

            $arr['poll'] = [
                'question' => $msg->poll_data['question'] ?? $msg->body,
                'day_number' => $msg->poll_data['day_number'] ?? null,
                'topic' => $msg->poll_data['topic'] ?? null,
                'total_votes' => $totalVotes,
                'my_vote_option_id' => $myVote?->option_id,
                'options' => $optionsWithStats,
            ];
        }

        return $arr;
    }

    private function batchParticipants(CourseDiscussion $discussion, $viewer): array
    {
        if (! $discussion->batch_id) {
            return ['students' => [], 'trainers' => [], 'courses' => []];
        }

        $batch = Batch::with(['course.category:id,name', 'trainers:id,name,user_code'])->find($discussion->batch_id);
        if (! $batch) {
            return ['students' => [], 'trainers' => [], 'courses' => []];
        }

        $categoryCourses = $batch->course?->category_id
            ? Course::where('category_id', $batch->course->category_id)->orderBy('id')->get(['id', 'title', 'total_days'])->toArray()
            : ($batch->course ? [['id' => $batch->course->id, 'title' => $batch->course->title, 'total_days' => $batch->course->total_days]] : []);

        if ($viewer->isStudent()) {
            $trainers = $batch->trainers->map(fn ($t) => [
                'id' => $t->id,
                'name' => $t->name,
                'user_code' => $t->user_code,
            ])->values()->all();

            return [
                'category_name' => $batch->course?->category?->name,
                'courses' => $categoryCourses,
                'students' => [],
                'trainers' => $trainers,
            ];
        }

        if ($viewer->isTrainer()) {
            $enrollments = Enrollment::with('user:id,name,user_code')
                ->where('batch_id', $batch->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->get()
                ->unique('user_id');

            $students = $enrollments->map(fn ($en) => [
                'id' => $en->user?->id,
                'name' => $en->user?->name,
                'user_code' => $en->user?->user_code,
            ])->filter(fn ($s) => ! empty($s['id']))->values()->all();

            return [
                'category_name' => $batch->course?->category?->name,
                'courses' => $categoryCourses,
                'students' => $students,
                'trainers' => [],
            ];
        }

        $enrollments = Enrollment::with('user:id,name,user_code')
            ->where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->unique('user_id');

        if ($viewer->isOrganization()) {
            $enrollments = $enrollments->where('company_id', $viewer->company_id);
        }

        $students = $enrollments->map(fn ($en) => [
            'id' => $en->user?->id,
            'name' => $en->user?->name,
            'user_code' => $en->user?->user_code,
        ])->filter(fn ($s) => ! empty($s['id']))->values()->all();

        $trainers = $batch->trainers->map(fn ($t) => [
            'id' => $t->id,
            'name' => $t->name,
            'user_code' => $t->user_code,
        ])->values()->all();

        return [
            'category_name' => $batch->course?->category?->name,
            'courses' => $categoryCourses,
            'students' => $students,
            'trainers' => $trainers,
        ];
    }
}
