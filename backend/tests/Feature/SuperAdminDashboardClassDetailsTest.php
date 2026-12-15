<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Company;
use App\Models\LiveClass;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class SuperAdminDashboardClassDetailsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_super_admin_dashboard_returns_class_details(): void
    {
        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', 'super_admin'))->firstOrFail();
        Sanctum::actingAs($superAdmin);

        $response = $this->getJson('/api/super-admin/dashboard')
            ->assertOk()
            ->assertJsonStructure([
                'stats' => ['active_classes', 'active_batches', 'total_batches'],
                'upcoming_schedules',
                'class_details' => [
                    'summary' => [
                        'total_sessions',
                        'live_now_count',
                        'upcoming_count',
                        'completed_sessions_count',
                        'active_batches_count',
                        'total_batches_count',
                        'pending_class_updates_count',
                    ],
                    'sessions',
                    'batches',
                    'recent_updates',
                ],
                'pie_charts' => [
                    'enrollment_status',
                    'attendance',
                    'organizations',
                ],
            ]);

        $classDetails = $response->json('class_details');
        $this->assertGreaterThan(0, count($classDetails['batches']));

        $firstBatch = $classDetails['batches'][0];
        $this->assertArrayHasKey('batch_code', $firstBatch);
        $this->assertArrayHasKey('class_days', $firstBatch);
        $this->assertArrayHasKey('start_time', $firstBatch);
        $this->assertArrayHasKey('end_time', $firstBatch);
        $this->assertArrayHasKey('trainers', $firstBatch);
        $this->assertArrayHasKey('students_count', $firstBatch);

        if (LiveClass::exists()) {
            $this->assertGreaterThan(0, count($classDetails['sessions']));
            $firstSession = $classDetails['sessions'][0];
            $this->assertArrayHasKey('topic_label', $firstSession);
            $this->assertArrayHasKey('meeting_status', $firstSession);
            $this->assertArrayHasKey('trainer', $firstSession);
            $this->assertArrayHasKey('batch', $firstSession);
        }

        $organizationCompany = Company::where('company_type', 'organization')->first();
        if ($organizationCompany) {
            $filtered = $this->getJson("/api/super-admin/dashboard?company_id={$organizationCompany->id}")
                ->assertOk();

            $expectedBatches = Batch::where('owner_company_id', $organizationCompany->id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $organizationCompany->id))
                ->count();

            $this->assertSame($expectedBatches, $filtered->json('class_details.summary.total_batches_count'));
        }
    }

    public function test_super_admin_dashboard_supports_date_range_filters(): void
    {
        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', 'super_admin'))->firstOrFail();
        Sanctum::actingAs($superAdmin);

        $today = now()->toDateString();
        $weekAgo = now()->subDays(6)->toDateString();

        $rangeResponse = $this->getJson("/api/super-admin/dashboard?date_from={$weekAgo}&date_to={$today}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $weekAgo)
            ->assertJsonPath('filters.date_to', $today);

        $this->assertIsInt($rangeResponse->json('stats.total_courses'));

        // Reversed range should normalize cleanly
        $this->getJson("/api/super-admin/dashboard?date_from={$today}&date_to={$weekAgo}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $weekAgo)
            ->assertJsonPath('filters.date_to', $today);

        // Single-sided bound & future empty range
        $futureDate = now()->addYears(5)->toDateString();
        $emptyFuture = $this->getJson("/api/super-admin/dashboard?date_from={$futureDate}&date_to={$futureDate}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $futureDate)
            ->assertJsonPath('filters.date_to', $futureDate);

        $this->assertSame(0, $emptyFuture->json('stats.total_courses'));
        $this->assertSame(0, $emptyFuture->json('stats.total_students'));
    }

    public function test_role_dashboards_support_date_range_filters(): void
    {
        $today = now()->toDateString();
        $weekAgo = now()->subDays(6)->toDateString();
        $futureDate = now()->addYears(5)->toDateString();

        $orgUser = User::whereHas('role', fn ($q) => $q->where('name', 'organization'))->firstOrFail();
        Sanctum::actingAs($orgUser);
        $this->getJson("/api/organization/dashboard?date_from={$weekAgo}&date_to={$today}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $weekAgo)
            ->assertJsonPath('filters.date_to', $today);
        $orgEmpty = $this->getJson("/api/organization/dashboard?date_from={$futureDate}&date_to={$futureDate}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $futureDate);
        $this->assertSame(0, $orgEmpty->json('stats.total_students'));

        $trainerUser = User::whereHas('role', fn ($q) => $q->where('name', 'trainer'))->firstOrFail();
        Sanctum::actingAs($trainerUser);
        $this->getJson("/api/trainer/dashboard?date_from={$weekAgo}&date_to={$today}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $weekAgo)
            ->assertJsonPath('filters.date_to', $today);
        $trainerEmpty = $this->getJson("/api/trainer/dashboard?date_from={$futureDate}&date_to={$futureDate}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $futureDate);
        $this->assertSame(0, $trainerEmpty->json('stats.total_students'));

        $studentUser = User::whereHas('role', fn ($q) => $q->where('name', 'student'))->firstOrFail();
        Sanctum::actingAs($studentUser);
        $this->getJson("/api/student/dashboard?date_from={$weekAgo}&date_to={$today}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $weekAgo)
            ->assertJsonPath('filters.date_to', $today);
        $studentEmpty = $this->getJson("/api/student/dashboard?date_from={$futureDate}&date_to={$futureDate}")
            ->assertOk()
            ->assertJsonPath('filters.date_from', $futureDate);
        $this->assertSame(0, $studentEmpty->json('stats.upcoming_classes'));
    }
}
