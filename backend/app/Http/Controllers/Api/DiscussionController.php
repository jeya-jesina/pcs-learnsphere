<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\DiscussionMessage;
use App\Models\DiscussionRead;
use App\Models\Enrollment;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class DiscussionController extends Controller
{
    public function rooms(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        if ($user->isSuperAdmin()) {
            $rooms = CourseDiscussion::with(['course:id,title', 'batch:id,name,batch_code'])->withCount('messages')->latest()->get();
        } elseif ($user->isVendor()) {
            $batchIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('id');
            $courseIds = Course::where('company_id', $user->company_id)->pluck('id');

            $rooms = CourseDiscussion::with(['course:id,title', 'batch:id,name,batch_code'])
                ->withCount('messages')
                ->where(fn ($q) => $q->whereIn('batch_id', $batchIds)->orWhere(fn ($s) => $s->whereNull('batch_id')->whereIn('course_id', $courseIds)))
                ->latest()
                ->get();
        } elseif ($user->isTrainer()) {
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $courseIds = TenantAccessService::trainerCourseIds($user);

            $rooms = CourseDiscussion::with(['course:id,title', 'batch:id,name,batch_code'])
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

            $rooms = CourseDiscussion::with(['course:id,title', 'batch:id,name,batch_code'])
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
        $formatted = $rooms->map(function (CourseDiscussion $room) use ($reads) {
            $lastReadId = $reads[$room->id]->last_read_message_id ?? 0;
            $unreadCount = DiscussionMessage::where('discussion_id', $room->id)
                ->where('id', '>', $lastReadId)
                ->count();

            return [
                ...$room->toArray(),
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
            'lesson:id,title',
        ])
            ->where('discussion_id', $discussion->id)
            ->when($type, fn ($q) => $q->where('message_type', $type))
            ->when($search, fn ($q) => $q->where('body', 'like', "%{$search}%"))
            ->orderBy('created_at')
            ->get()
            ->map(function (DiscussionMessage $msg) {
                return [
                    ...$msg->toArray(),
                    'has_attachment' => (bool) $msg->attachment_path,
                    'attachment_url' => $msg->attachment_path ? url('/api/discussion-messages/' . $msg->id . '/attachment') : null,
                ];
            });

        $lastMsgId = $messages->last()['id'] ?? null;
        if ($lastMsgId) {
            DiscussionRead::updateOrCreate(
                ['discussion_id' => $discussion->id, 'user_id' => $user->id],
                ['last_read_message_id' => $lastMsgId, 'last_read_at' => now()]
            );
        }

        return response()->json([
            'discussion' => $discussion->load(['course:id,title', 'batch:id,name,batch_code']),
            'messages' => $messages,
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
            'body' => ['required_without:attachment', 'nullable', 'string', 'max:4000'],
            'message_type' => ['sometimes', Rule::in(['message', 'announcement', 'doubt', 'resource'])],
            'parent_id' => ['nullable', 'integer', 'exists:discussion_messages,id'],
            'lesson_id' => ['nullable', 'integer', 'exists:lessons,id'],
            'assignment_id' => ['nullable', 'integer', 'exists:assignments,id'],
            'resource_url' => ['nullable', 'url', 'max:500'],
            'attachment' => ['nullable', 'file', 'mimes:pdf,doc,docx,ppt,pptx,txt,png,jpg,jpeg,zip,py,js,php', 'max:15360'],
        ]);

        $type = $data['message_type'] ?? 'message';
        if ($type === 'announcement' && $user->isStudent()) {
            $type = 'message';
        }

        $attachmentPath = null;
        $attachmentName = null;
        if ($request->hasFile('attachment')) {
            $file = $request->file('attachment');
            $attachmentPath = $file->store('discussion_attachments', 'local');
            $attachmentName = $file->getClientOriginalName();
        }

        $message = DiscussionMessage::create([
            'discussion_id' => $discussion->id,
            'user_id' => $user->id,
            'parent_id' => $data['parent_id'] ?? null,
            'lesson_id' => $data['lesson_id'] ?? null,
            'assignment_id' => $data['assignment_id'] ?? null,
            'message_type' => $type,
            'body' => trim((string) ($data['body'] ?? ($attachmentName ? "Shared resource: {$attachmentName}" : ''))),
            'resource_url' => $data['resource_url'] ?? null,
            'attachment_path' => $attachmentPath,
            'attachment_name' => $attachmentName,
            'reactions' => [],
        ]);

        DiscussionRead::updateOrCreate(
            ['discussion_id' => $discussion->id, 'user_id' => $user->id],
            ['last_read_message_id' => $message->id, 'last_read_at' => now()]
        );

        $message->load(['user:id,user_code,name,role_id,company_id', 'user.role:id,name,display_name', 'user.company:id,company_name', 'parent.user:id,name', 'lesson:id,title']);

        return response()->json([
            'message' => [
                ...$message->toArray(),
                'has_attachment' => (bool) $message->attachment_path,
                'attachment_url' => $message->attachment_path ? url('/api/discussion-messages/' . $message->id . '/attachment') : null,
            ],
        ], 201);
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

        return response()->file(Storage::disk('local')->path($message->attachment_path), [
            'Content-Disposition' => 'inline; filename="' . ($message->attachment_name ?: basename($message->attachment_path)) . '"',
            'Cache-Control' => 'private, no-store, max-age=0',
        ]);
    }

    public function editMessage(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user();
        if ((int) $message->user_id !== (int) $user->id) {
            return response()->json(['message' => 'You can only edit your own messages.'], 403);
        }

        $data = $request->validate(['body' => ['required', 'string', 'max:4000']]);
        $message->update(['body' => $data['body'], 'edited_at' => now()]);

        return response()->json(['message' => $message->fresh(['user:id,user_code,name,role_id,company_id', 'user.role:id,name,display_name', 'user.company:id,company_name'])]);
    }

    public function deleteMessage(Request $request, DiscussionMessage $message): JsonResponse
    {
        $user = $request->user()->load('role');
        $isOwner = (int) $message->user_id === (int) $user->id;
        $isModerator = $user->isSuperAdmin() || $user->isTrainer() || $user->isVendor();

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
}
