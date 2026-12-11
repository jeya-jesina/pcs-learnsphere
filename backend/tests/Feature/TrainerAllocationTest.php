<?php

namespace Tests\Feature;

use App\Mail\PlatformNotificationMail;
use App\Models\Course;
use App\Models\Notification;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TrainerAllocationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_trainer_details_saved_without_email_until_allocated(): void
    {
        Mail::fake();

        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', 'super_admin'))->firstOrFail();
        $course = Course::firstOrFail();
        Sanctum::actingAs($superAdmin);

        // Step 1: Enter and save trainer details first
        $saveRes = $this->postJson('/api/super-admin/users', [
            'role' => 'trainer',
            'name' => 'Vikram Sundar',
            'email' => 'vikram.trainer@pcs.test',
            'phone' => '+91 98400 22334',
            'employment_type' => 'full_time',
            'expertise' => 'Java, Spring Boot',
        ])->assertCreated()
            ->assertJsonPath('email_delivery.sent', false)
            ->assertJsonPath('email_delivery.status', 'deferred')
            ->assertJsonPath('user.status', 'pending')
            ->assertJsonPath('user.is_trainer_allocated', false);

        $trainerId = $saveRes->json('user.id');
        $trainerCode = $saveRes->json('user.user_code');

        // No email or notification sent when initially stored
        Mail::assertNothingSent();
        $this->assertSame(0, Notification::where('user_id', $trainerId)->count());
        $this->assertNull(User::findOrFail($trainerId)->trainer_allocated_at);

        // Unallocated trainer cannot log in yet
        $this->postJson('/api/auth/login', [
            'login_id' => $trainerCode,
            'password' => 'Vikram@1234',
        ])->assertStatus(422);

        // Step 2: Allocate the saved person as a Trainer later
        $allocRes = $this->postJson("/api/super-admin/users/{$trainerId}/allocate-trainer", [
            'eligible_course_ids' => [$course->id],
        ])->assertOk()
            ->assertJsonPath('email_delivery.sent', true)
            ->assertJsonPath('user.status', 'active')
            ->assertJsonPath('user.is_trainer_allocated', true);

        $this->assertNotNull($allocRes->json('user.trainer_allocated_at'));
        $this->assertSame(1, Notification::where('user_id', $trainerId)->where('type', 'trainer_allocated')->count());

        $password = null;
        Mail::assertSent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$password, $trainerCode) {
            if (! $mail->hasTo('vikram.trainer@pcs.test')) {
                return false;
            }
            $this->assertStringContainsString("Trainer ID: {$trainerCode}", (string) $mail->highlightBox);
            if (preg_match('/Password:\s*(\S+)/', (string) $mail->highlightBox, $m)) {
                $password = $m[1];
            }
            return true;
        });
        $this->assertNotNull($password);

        // Allocating again is blocked to avoid duplicate credential emails
        $this->postJson("/api/super-admin/users/{$trainerId}/allocate-trainer")->assertStatus(422);

        // Trainer can now log in with Trainer ID & emailed password
        $this->postJson('/api/auth/login', [
            'login_id' => $trainerCode,
            'password' => $password,
        ])->assertOk()
            ->assertJsonPath('user.role', 'trainer');
    }

    public function test_assigning_saved_trainer_to_batch_allocates_and_emails_credentials(): void
    {
        Mail::fake();

        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', 'super_admin'))->firstOrFail();
        $course = Course::where('status', 'published')->firstOrFail();
        Sanctum::actingAs($superAdmin);

        $saveRes = $this->postJson('/api/super-admin/users', [
            'role' => 'trainer',
            'name' => 'Nandini Iyer',
            'email' => 'nandini.trainer@pcs.test',
            'employment_type' => 'part_time',
            'expertise' => 'Data Science',
            'eligible_course_ids' => [$course->id],
        ])->assertCreated()
            ->assertJsonPath('user.status', 'pending');

        $trainerId = $saveRes->json('user.id');
        Mail::assertNothingSent();

        // Assign saved trainer to a new batch -> auto-allocates and sends credentials + batch assignment email
        $this->postJson('/api/batches', [
            'course_id' => $course->id,
            'name' => 'Deferred Trainer Batch',
            'batch_type' => 'cross_company',
            'start_date' => now()->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$trainerId],
        ])->assertCreated();

        $trainer = User::findOrFail($trainerId);
        $this->assertSame('active', $trainer->status);
        $this->assertNotNull($trainer->trainer_allocated_at);
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('nandini.trainer@pcs.test'));
    }
}
