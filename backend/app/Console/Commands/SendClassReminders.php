<?php

namespace App\Console\Commands;

use App\Mail\PlatformNotificationMail;
use App\Models\Enrollment;
use App\Models\LiveClass;
use App\Services\TenantAccessService;
use Illuminate\Console\Command;

class SendClassReminders extends Command
{
    protected $signature = 'lms:send-class-reminders';

    protected $description = 'Send email and in-app reminders for upcoming live classes before start time without duplicates';

    public function handle(): int
    {
        $now = now();

        $dueClasses = LiveClass::with(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,user_code,name,email,company_id', 'replacementTrainer:id,user_code,name,email,company_id'])
            ->whereIn('status', ['scheduled', 'rescheduled'])
            ->whereNull('reminder_sent_at')
            ->where('scheduled_at', '>=', $now->copy()->subMinutes(2))
            ->where('scheduled_at', '<=', $now->copy()->addMinutes(120))
            ->get()
            ->filter(function (LiveClass $session) use ($now) {
                $lead = max(5, (int) ($session->reminder_minutes_before ?? 15));
                return $session->scheduled_at->lte($now->copy()->addMinutes($lead));
            });

        $count = 0;
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        foreach ($dueClasses as $session) {
            $tz = $session->timezone ?? 'Asia/Kolkata';
            $localTime = $session->scheduled_at->copy()->timezone($tz)->format('d M Y, h:i A') . " ({$tz})";

            $enrollments = Enrollment::with('user:id,name,email,user_code,company_id')
                ->where('course_id', $session->course_id)
                ->when($session->batch_id, fn ($q) => $q->where('batch_id', $session->batch_id))
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->get();

            foreach ($enrollments as $enrollment) {
                if (! $enrollment->user) {
                    continue;
                }
                TenantAccessService::notify(
                    $enrollment->user_id,
                    'Upcoming Class Reminder',
                    "{$session->title} starts at {$localTime}. Click Join Class to enter.",
                    'class_reminder',
                    '/student/live-classes',
                    $enrollment->company_id,
                    false
                );
                TenantAccessService::sendMailSafe(
                    $enrollment->user->email,
                    new PlatformNotificationMail(
                        mailSubject: "Reminder: {$session->title} starts soon",
                        recipientName: $enrollment->user->name,
                        heading: 'Upcoming Live Class Reminder',
                        lines: [
                            "Your live session for {$session->course?->title} is starting soon at {$localTime}.",
                            'Use the Join Class link inside PCS LearnSphere or open the configured session portal below.',
                        ],
                        actionLabel: 'Join Live Class',
                        actionUrl: "{$frontendUrl}/student/live-classes",
                        highlightBox: "Session: {$session->title}\nBatch: " . ($session->batch?->name ?? 'Course Session') . "\nTime: {$localTime}"
                    ),
                    'class_reminder',
                    ['company_id' => $enrollment->company_id, 'recipient_user_id' => $enrollment->user_id, 'related_type' => LiveClass::class, 'related_id' => $session->id]
                );
            }

            $activeTrainer = $session->replacementTrainer ?? $session->trainer;
            if ($activeTrainer) {
                TenantAccessService::notify(
                    $activeTrainer->id,
                    'Trainer Class Reminder',
                    "Your scheduled class '{$session->title}' starts at {$localTime}.",
                    'class_reminder',
                    '/trainer/live-classes',
                    $activeTrainer->company_id,
                    false
                );
                TenantAccessService::sendMailSafe(
                    $activeTrainer->email,
                    new PlatformNotificationMail(
                        mailSubject: "Trainer Reminder: {$session->title} starts soon",
                        recipientName: $activeTrainer->name,
                        heading: 'Upcoming Class Reminder',
                        lines: ["Your scheduled live class '{$session->title}' starts at {$localTime}."],
                        actionLabel: 'Open Class Controls',
                        actionUrl: "{$frontendUrl}/trainer/live-classes",
                        highlightBox: "Course: {$session->course?->title}\nBatch: " . ($session->batch?->name ?? 'Course Session') . "\nTime: {$localTime}"
                    ),
                    'class_reminder',
                    ['company_id' => $session->company_id, 'recipient_user_id' => $activeTrainer->id, 'related_type' => LiveClass::class, 'related_id' => $session->id]
                );
            }

            $session->update(['reminder_sent_at' => now()]);
            $count++;
        }

        $this->info("Sent reminders for {$count} live class(es).");

        return self::SUCCESS;
    }
}
