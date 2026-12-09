<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Course;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MultiModuleCourseAndBatchConflictTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_super_admin_can_create_single_course_with_multiple_modules_and_lessons(): void
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);

        $catRes = $this->postJson('/api/super-admin/categories', [
            'name' => 'AI & Data Engineering',
            'description' => 'Artificial Intelligence & Data curriculum',
        ])->assertCreated();
        $categoryId = $catRes->json('category.id');

        $createRes = $this->postJson('/api/courses', [
            'category_id' => $categoryId,
            'description' => 'Comprehensive AI program with Python and Deep Learning modules.',
            'is_public' => true,
            'modules' => [
                [
                    'title' => 'Python',
                    'lessons' => [
                        ['day_number' => 1, 'topic' => 'Python Basics', 'subtopics_text' => 'Variables, Data Types', 'duration_minutes' => 60, 'notes_content' => 'Day 1 Python notes'],
                        ['day_number' => 2, 'topic' => 'Control Flow', 'subtopics_text' => 'Loops, Conditions', 'duration_minutes' => 60, 'notes_content' => 'Day 2 Python notes'],
                    ],
                ],
                [
                    'title' => 'Deep Learning',
                    'lessons' => [
                        ['day_number' => 1, 'topic' => 'Neural Networks', 'subtopics_text' => 'Perceptron, Activation', 'duration_minutes' => 90, 'notes_content' => 'Day 1 DL notes'],
                        ['day_number' => 2, 'topic' => 'CNN Architectures', 'subtopics_text' => 'Convolution, Pooling', 'duration_minutes' => 90, 'notes_content' => 'Day 2 DL notes'],
                        ['day_number' => 3, 'topic' => 'Transformers', 'subtopics_text' => 'Attention, Self-Attention', 'duration_minutes' => 90, 'notes_content' => 'Day 3 DL notes'],
                    ],
                ],
            ],
        ])->assertCreated();

        $courseId = $createRes->json('course.id');
        $this->assertSame('Python, Deep Learning', $createRes->json('course.title'));
        $this->assertSame(5, $createRes->json('course.total_days'));

        // Verify courses list returns course with 2 modules & 5 lessons
        $listRes = $this->getJson('/api/courses')->assertOk();
        $listed = collect($listRes->json('courses'))->firstWhere('id', $courseId);
        $this->assertNotNull($listed);
        $this->assertSame(2, $listed['modules_count']);
        $this->assertSame(5, $listed['lessons_count']);
        $this->assertSame('Python, Deep Learning', $listed['module_names']);

        // Verify course show returns numbered modules & lessons
        $showRes = $this->getJson("/api/courses/{$courseId}")->assertOk();
        $this->assertSame(2, $showRes->json('course.modules_count'));
        $this->assertSame(5, $showRes->json('course.total_lessons_count'));
        $this->assertSame(1, $showRes->json('course.modules.0.module_number'));
        $this->assertSame('Python', $showRes->json('course.modules.0.title'));
        $this->assertCount(2, $showRes->json('course.modules.0.lessons'));
        $this->assertSame(2, $showRes->json('course.modules.1.module_number'));
        $this->assertSame('Deep Learning', $showRes->json('course.modules.1.title'));
        $this->assertCount(3, $showRes->json('course.modules.1.lessons'));

        // Update module name via API
        $moduleId = $showRes->json('course.modules.1.id');
        $this->postJson("/api/modules/{$moduleId}", [
            'title' => 'Deep Learning & Neural Nets',
        ])->assertOk()->assertJsonPath('module.title', 'Deep Learning & Neural Nets');

        // Delete newly added module
        $addedMod = $this->postJson("/api/courses/{$courseId}/modules", [
            'title' => 'Temporary Module',
        ])->assertCreated()->json('module');
        $this->deleteJson("/api/modules/{$addedMod['id']}")->assertOk();
    }

    public function test_trainer_and_student_cannot_be_assigned_to_same_time_batch_but_can_join_different_timing(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $company = Company::where('company_type', 'owner')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        Sanctum::actingAs($superAdmin);

        $catId = $this->postJson('/api/super-admin/categories', [
            'name' => 'Schedule Conflict Track',
        ])->assertCreated()->json('category.id');

        $courseA = $this->postJson('/api/courses', [
            'category_id' => $catId,
            'description' => 'Course A',
            'modules' => [['title' => 'Python', 'lessons' => [['day_number' => 1, 'topic' => 'Basics']]]],
            'trainer_ids' => [$trainer->id],
        ])->assertCreated()->json('course');

        $courseB = $this->postJson('/api/courses', [
            'category_id' => $catId,
            'description' => 'Course B',
            'modules' => [['title' => 'ML', 'lessons' => [['day_number' => 1, 'topic' => 'Intro']]]],
            'trainer_ids' => [$trainer->id],
        ])->assertCreated()->json('course');

        $student = User::create([
            'company_id' => $company->id,
            'role_id' => $studentRole->id,
            'user_code' => 'STD-SCH-001',
            'name' => 'Schedule Test Student',
            'email' => 'sched.student@example.com',
            'password' => bcrypt('Pass@12345'),
            'status' => 'active',
        ]);

        // 1. Create Batch 1 (Mon/Wed/Fri 10:00 - 11:30) with trainer and student
        $batch1 = $this->postJson('/api/batches', [
            'category_id' => $catId,
            'course_id' => $courseA['id'],
            'name' => 'Morning Batch 1',
            'start_date' => '2026-12-10',
            'end_date' => '2027-01-30',
            'class_days' => ['Mon', 'Wed', 'Fri'],
            'start_time' => '10:00',
            'end_time' => '11:30',
            'timezone' => 'Asia/Kolkata',
            'trainer_ids' => [$trainer->id],
            'student_ids' => [$student->id],
        ])->assertCreated()->json('batch');

        // 2. Eligible list flags conflict for overlapping schedule and clears for different timing
        $conflictInst = $this->getJson('/api/instructors?course_id=' . $courseB['id'] . '&start_date=2026-12-15&class_days=Mon,Wed&start_time=10:30&end_time=12:00&timezone=Asia/Kolkata')
            ->assertOk();
        $flaggedTrainer = collect($conflictInst->json('instructors'))->firstWhere('id', $trainer->id);
        $this->assertTrue((bool) ($flaggedTrainer['has_schedule_conflict'] ?? false));

        $freeInst = $this->getJson('/api/instructors?course_id=' . $courseB['id'] . '&start_date=2026-12-15&class_days=Mon,Wed&start_time=14:00&end_time=15:30&timezone=Asia/Kolkata')
            ->assertOk();
        $clearTrainer = collect($freeInst->json('instructors'))->firstWhere('id', $trainer->id);
        $this->assertFalse((bool) ($clearTrainer['has_schedule_conflict'] ?? true));

        // 3. Attempting to assign the SAME trainer to Batch 2 at overlapping time (10:30 - 12:00) MUST fail
        $trainerConflictRes = $this->postJson('/api/batches', [
            'category_id' => $catId,
            'course_id' => $courseB['id'],
            'name' => 'Overlapping Trainer Batch',
            'start_date' => '2026-12-15',
            'end_date' => '2027-01-30',
            'class_days' => ['Mon', 'Wed'],
            'start_time' => '10:30',
            'end_time' => '12:00',
            'timezone' => 'Asia/Kolkata',
            'trainer_ids' => [$trainer->id],
        ])->assertStatus(422);
        $this->assertStringContainsString('Already this trainer', $trainerConflictRes->json('message'));

        // 4. Attempting to assign the SAME student to Batch 2 at overlapping time (10:30 - 12:00) MUST fail
        $studentConflictRes = $this->postJson('/api/batches', [
            'category_id' => $catId,
            'course_id' => $courseB['id'],
            'name' => 'Overlapping Student Batch',
            'start_date' => '2026-12-15',
            'end_date' => '2027-01-30',
            'class_days' => ['Wed', 'Fri'],
            'start_time' => '11:00',
            'end_time' => '12:30',
            'timezone' => 'Asia/Kolkata',
            'student_ids' => [$student->id],
        ])->assertStatus(422);
        $this->assertStringContainsString('Already this student', $studentConflictRes->json('message'));

        // 5. Create Batch 2 with NO trainers/students first at overlapping time, then test assignTrainers & addStudents endpoints also block
        $overlapBatch = $this->postJson('/api/batches', [
            'category_id' => $catId,
            'course_id' => $courseB['id'],
            'name' => 'Overlap Check Empty Batch',
            'start_date' => '2026-12-15',
            'end_date' => '2027-01-30',
            'class_days' => ['Mon'],
            'start_time' => '10:00',
            'end_time' => '11:00',
            'timezone' => 'Asia/Kolkata',
        ])->assertCreated()->json('batch');

        $this->postJson("/api/batches/{$overlapBatch['id']}/trainers", [
            'trainer_ids' => [$trainer->id],
        ])->assertStatus(422);

        $this->postJson("/api/batches/{$overlapBatch['id']}/students/bulk", [
            'student_ids' => [$student->id],
        ])->assertStatus(422);

        // 6. Assigning SAME trainer AND SAME student to a DIFFERENT timing (14:00 - 15:30) MUST SUCCEED
        $differentTimeBatch = $this->postJson('/api/batches', [
            'category_id' => $catId,
            'course_id' => $courseB['id'],
            'name' => 'Afternoon Batch 2',
            'start_date' => '2026-12-15',
            'end_date' => '2027-01-30',
            'class_days' => ['Mon', 'Wed', 'Fri'],
            'start_time' => '14:00',
            'end_time' => '15:30',
            'timezone' => 'Asia/Kolkata',
            'trainer_ids' => [$trainer->id],
            'student_ids' => [$student->id],
        ])->assertCreated()->json('batch');

        $this->assertNotSame($batch1['id'], $differentTimeBatch['id']);
        $this->assertDatabaseHas('batch_trainers', [
            'batch_id' => $differentTimeBatch['id'],
            'trainer_id' => $trainer->id,
        ]);
        $this->assertDatabaseHas('enrollments', [
            'batch_id' => $differentTimeBatch['id'],
            'user_id' => $student->id,
            'course_id' => $courseB['id'],
        ]);
    }

    public function test_super_admin_can_update_and_delete_batch_with_cleanup(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $company = Company::where('company_type', 'owner')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        Sanctum::actingAs($superAdmin);

        $catId = $this->postJson('/api/super-admin/categories', [
            'name' => 'Batch CRUD Track',
        ])->assertCreated()->json('category.id');

        $course = $this->postJson('/api/courses', [
            'category_id' => $catId,
            'description' => 'Batch CRUD Course',
            'modules' => [['title' => 'Module 1', 'lessons' => [['day_number' => 1, 'topic' => 'Day 1']]]],
            'trainer_ids' => [$trainer->id],
        ])->assertCreated()->json('course');

        $student1 = User::create([
            'company_id' => $company->id,
            'role_id' => $studentRole->id,
            'course_id' => $course['id'],
            'user_code' => 'STU-CRUD-01',
            'name' => 'CRUD Student One',
            'email' => 'crud-student-1@example.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $student2 = User::create([
            'company_id' => $company->id,
            'role_id' => $studentRole->id,
            'course_id' => $course['id'],
            'user_code' => 'STU-CRUD-02',
            'name' => 'CRUD Student Two',
            'email' => 'crud-student-2@example.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $batch = $this->postJson('/api/batches', [
            'category_id' => $catId,
            'name' => 'Initial Batch Name',
            'start_date' => '2026-12-10',
            'end_date' => '2027-01-20',
            'class_days' => ['Mon', 'Wed', 'Fri'],
            'start_time' => '10:00',
            'end_time' => '11:30',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/abc-defg-hij',
            'max_capacity' => 40,
            'trainer_ids' => [$trainer->id],
            'student_ids' => [$student1->id],
        ])->assertCreated()->json('batch');

        // Index returns student_ids for Super Admin edit modal
        $indexRes = $this->getJson('/api/batches')->assertOk();
        $listed = collect($indexRes->json('batches'))->firstWhere('id', $batch['id']);
        $this->assertNotNull($listed);
        $this->assertSame([$student1->id], $listed['student_ids']);

        // Non-super-admin cannot update or delete
        Sanctum::actingAs($trainer);
        $this->putJson("/api/batches/{$batch['id']}", ['name' => 'Unauthorized Rename'])->assertForbidden();
        $this->deleteJson("/api/batches/{$batch['id']}")->assertForbidden();

        // Super Admin updates batch (same trainer/student should not conflict with self; student1 replaced by student2)
        Sanctum::actingAs($superAdmin);
        $updateRes = $this->putJson("/api/batches/{$batch['id']}", [
            'category_id' => $catId,
            'name' => 'Updated Batch Name',
            'start_date' => '2026-12-10',
            'end_date' => '2027-01-25',
            'class_days' => ['Tue', 'Thu'],
            'start_time' => '10:30',
            'end_time' => '12:00',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'zoom',
            'meeting_url' => 'https://zoom.us/j/123456789',
            'max_capacity' => 60,
            'status' => 'upcoming',
            'trainer_ids' => [$trainer->id],
            'student_ids' => [$student2->id],
        ])->assertOk();

        $this->assertSame('Updated Batch Name', $updateRes->json('batch.name'));
        $this->assertSame('upcoming', $updateRes->json('batch.status'));
        $this->assertDatabaseHas('enrollments', [
            'user_id' => $student2->id,
            'course_id' => $course['id'],
            'batch_id' => $batch['id'],
        ]);
        $this->assertDatabaseHas('enrollments', [
            'user_id' => $student1->id,
            'course_id' => $course['id'],
            'batch_id' => null,
        ]);

        // Super Admin deletes batch and cleans up sessions/discussions while unlinking enrollments
        $this->deleteJson("/api/batches/{$batch['id']}")->assertOk();

        $this->assertDatabaseMissing('batches', ['id' => $batch['id']]);
        $this->assertDatabaseMissing('live_classes', ['batch_id' => $batch['id']]);
        $this->assertDatabaseMissing('course_discussions', ['batch_id' => $batch['id']]);
        $this->assertDatabaseMissing('batch_trainers', ['batch_id' => $batch['id']]);
        $this->assertDatabaseHas('enrollments', [
            'user_id' => $student2->id,
            'course_id' => $course['id'],
            'batch_id' => null,
        ]);
    }
}
