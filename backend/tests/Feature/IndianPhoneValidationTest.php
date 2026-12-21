<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Course;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class IndianPhoneValidationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_profile_update_enforces_exact_ten_digit_indian_mobile(): void
    {
        $admin = User::whereHas('role', fn ($q) => $q->where('name', Role::SUPER_ADMIN))->firstOrFail();
        Sanctum::actingAs($admin);

        foreach (['98765', '98765432101', '98765abcde', '+919876543210', '98765 43210', '5123456789'] as $invalid) {
            $this->postJson('/api/auth/profile', [
                'name' => $admin->name,
                'phone' => $invalid,
            ])->assertStatus(422)->assertJsonValidationErrors(['phone']);
        }

        $this->postJson('/api/auth/profile', [
            'name' => $admin->name,
            'phone' => '9876543210',
        ])->assertOk()->assertJsonPath('user.phone', '9876543210');
    }

    public function test_organization_and_trainer_and_student_endpoints_reject_invalid_phones(): void
    {
        $admin = User::whereHas('role', fn ($q) => $q->where('name', Role::SUPER_ADMIN))->firstOrFail();
        $course = Course::firstOrFail();
        Sanctum::actingAs($admin);

        // Organization creation
        $this->postJson('/api/super-admin/organizations', [
            'company_name' => 'Phone Test Org',
            'company_email' => 'phonetest@org.test',
            'contact_person' => 'Test Person',
            'phone' => '+91 98400 12345',
            'address' => '123 Test St',
        ])->assertStatus(422)->assertJsonValidationErrors(['phone']);

        // Institution creation
        $this->postJson('/api/super-admin/institutions', [
            'institution_type' => 'institution',
            'company_name' => 'Test Inst',
            'name' => 'Test Contact',
            'contact_email' => 'instphone@org.test',
            'phone' => '98400abc12',
            'registration_type' => 'gst',
            'gst_number' => '33ABCDE1234F1Z5',
        ])->assertStatus(422)->assertJsonValidationErrors(['phone']);

        // Student creation (9 digits)
        $this->postJson('/api/super-admin/users', [
            'role' => 'student',
            'name' => 'Short Phone Student',
            'email' => 'shortphone@student.test',
            'phone' => '987654321',
            'college_name' => 'Test College',
            'degree' => 'B.E.',
            'purpose_of_joining' => 'Course',
            'course_id' => $course->id,
        ])->assertStatus(422)->assertJsonValidationErrors(['phone']);

        // Student creation (valid 10 digits)
        $this->postJson('/api/super-admin/users', [
            'role' => 'student',
            'name' => 'Valid Phone Student',
            'email' => 'validphone@student.test',
            'phone' => '9876543210',
            'college_name' => 'Test College',
            'degree' => 'B.E.',
            'purpose_of_joining' => 'Course',
            'course_id' => $course->id,
        ])->assertCreated()->assertJsonPath('user.phone', '9876543210');

        // Trainer creation (11 digits)
        $this->postJson('/api/super-admin/users', [
            'role' => 'trainer',
            'name' => 'Long Phone Trainer',
            'email' => 'longphone@trainer.test',
            'phone' => '98765432109',
        ])->assertStatus(422)->assertJsonValidationErrors(['phone']);
    }
}
