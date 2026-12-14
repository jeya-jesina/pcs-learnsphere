<?php

namespace Tests\Feature;

use App\Mail\PlatformNotificationMail;
use App\Models\Company;
use App\Models\Course;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class StudentAcademicFieldsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_organization_creates_views_and_edits_student_with_required_fields(): void
    {
        Mail::fake();

        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $course = Course::firstOrFail();
        Sanctum::actingAs($abcOrg);

        // Missing required fields must fail validation
        $this->postJson('/api/organization/users', [
            'role' => 'student',
            'name' => 'Incomplete Student',
            'email' => 'incomplete@abc.gmail.com',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['phone', 'college_name', 'degree', 'course_id', 'purpose_of_joining']);

        // Invalid phone and purpose_of_joining must fail validation
        $this->postJson('/api/organization/users', [
            'role' => 'student',
            'name' => 'Invalid Fields Student',
            'college_name' => 'Anna University',
            'email' => 'invalid@abc.gmail.com',
            'phone' => '12345',
            'degree' => 'B.E. CSE',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Job',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['phone', 'purpose_of_joining']);

        // Valid creation succeeds, generates STD- code, persists all fields, and sends email
        $createRes = $this->postJson('/api/organization/users', [
            'role' => 'student',
            'name' => 'Kavya Subramanian',
            'college_name' => 'SSN College of Engineering',
            'email' => 'kavya.s@abc.gmail.com',
            'phone' => '+91 98401 23456',
            'degree' => 'B.Tech Information Technology',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Internship',
        ])->assertCreated()
            ->assertJsonPath('user.name', 'Kavya Subramanian')
            ->assertJsonPath('user.college_name', 'SSN College of Engineering')
            ->assertJsonPath('user.email', 'kavya.s@abc.gmail.com')
            ->assertJsonPath('user.phone', '+91 98401 23456')
            ->assertJsonPath('user.degree', 'B.Tech Information Technology')
            ->assertJsonPath('user.course_id', $course->id)
            ->assertJsonPath('user.purpose_of_joining', 'Internship')
            ->assertJsonPath('email_delivery.sent', true);

        $studentId = $createRes->json('user.id');
        $studentCode = $createRes->json('user.user_code');
        $this->assertStringStartsWith('STD-', $studentCode);

        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('kavya.s@abc.gmail.com'));

        $this->assertDatabaseHas('users', [
            'id' => $studentId,
            'user_code' => $studentCode,
            'name' => 'Kavya Subramanian',
            'college_name' => 'SSN College of Engineering',
            'email' => 'kavya.s@abc.gmail.com',
            'phone' => '+91 98401 23456',
            'degree' => 'B.Tech Information Technology',
            'purpose_of_joining' => 'Internship',
        ]);

        // Student list and details endpoints return the new fields
        $listRes = $this->getJson('/api/organization/users?role=student')->assertOk();
        $listed = collect($listRes->json('users'))->firstWhere('id', $studentId);
        $this->assertSame('SSN College of Engineering', $listed['college_name']);
        $this->assertSame('B.Tech Information Technology', $listed['degree']);
        $this->assertSame('Internship', $listed['purpose_of_joining']);

        $this->getJson("/api/organization/users/{$studentId}")
            ->assertOk()
            ->assertJsonPath('user.college_name', 'SSN College of Engineering')
            ->assertJsonPath('user.degree', 'B.Tech Information Technology')
            ->assertJsonPath('user.purpose_of_joining', 'Internship');

        // Authorized organization can edit student fields
        $this->putJson("/api/organization/users/{$studentId}", [
            'name' => 'Kavya S.',
            'college_name' => 'MIT Campus, Anna University',
            'email' => 'kavya.s@abc.gmail.com',
            'phone' => '+91 98401 99999',
            'degree' => 'M.E. Software Engineering',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Project',
            'status' => 'active',
        ])->assertOk()
            ->assertJsonPath('user.name', 'Kavya S.')
            ->assertJsonPath('user.college_name', 'MIT Campus, Anna University')
            ->assertJsonPath('user.degree', 'M.E. Software Engineering')
            ->assertJsonPath('user.purpose_of_joining', 'Project');

        // Super Admin privacy enforcement: sees Organization Student ID/Name/College/Course/Degree/Purpose, NOT email or phone
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);
        $this->getJson("/api/super-admin/users/{$studentId}")
            ->assertOk()
            ->assertJsonPath('user.name', 'Kavya S.')
            ->assertJsonPath('user.college_name', 'MIT Campus, Anna University')
            ->assertJsonPath('user.email', null)
            ->assertJsonPath('user.phone', null);

        // Another organization cannot edit this student
        $xyzOrg = User::where('email', 'org@xyz.gmail.com')->firstOrFail();
        Sanctum::actingAs($xyzOrg);
        $this->putJson("/api/organization/users/{$studentId}", [
            'name' => 'Unauthorized Edit',
            'college_name' => 'Other College',
            'email' => 'kavya.s@abc.gmail.com',
            'phone' => '+91 98401 99999',
            'degree' => 'BCA',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Project',
        ])->assertForbidden();
    }

    public function test_super_admin_creates_and_edits_student_with_required_fields(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $pcsCompany = Company::where('company_type', 'owner')->firstOrFail();
        $course = Course::firstOrFail();
        Sanctum::actingAs($superAdmin);

        $this->postJson('/api/super-admin/users', [
            'role' => 'student',
            'management_type' => 'super_admin_managed',
            'company_id' => $pcsCompany->id,
            'name' => 'Missing Fields Student',
            'email' => 'missing.sa@pcs.gmail.com',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['phone', 'college_name', 'degree', 'course_id', 'purpose_of_joining']);

        $res = $this->postJson('/api/super-admin/users', [
            'role' => 'student',
            'management_type' => 'super_admin_managed',
            'company_id' => $pcsCompany->id,
            'name' => 'Dinesh Kumar',
            'college_name' => 'Thiagarajar College of Engineering',
            'email' => 'dinesh.k@pcs.gmail.com',
            'phone' => '+91 97890 11223',
            'degree' => 'MCA',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Project',
        ])->assertCreated()
            ->assertJsonPath('user.college_name', 'Thiagarajar College of Engineering')
            ->assertJsonPath('user.degree', 'MCA')
            ->assertJsonPath('user.purpose_of_joining', 'Project')
            ->assertJsonPath('email_delivery.sent', true);

        $studentId = $res->json('user.id');
        $this->assertStringStartsWith('STD-', $res->json('user.user_code'));

        $this->putJson("/api/super-admin/users/{$studentId}", [
            'name' => 'Dinesh Kumar R',
            'college_name' => 'TCE Madurai',
            'email' => 'dinesh.k@pcs.gmail.com',
            'phone' => '+91 97890 44556',
            'degree' => 'M.Sc Data Science',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Course',
        ])->assertOk()
            ->assertJsonPath('user.college_name', 'TCE Madurai')
            ->assertJsonPath('user.degree', 'M.Sc Data Science')
            ->assertJsonPath('user.purpose_of_joining', 'Course');
    }
}
