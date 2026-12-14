<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\PlatformSetting;
use App\Models\Role;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed only the minimal fresh system foundation (roles, PCS owner company,
     * one Super Admin account, and default settings) with zero sample/demo data.
     */
    public function run(): void
    {
        $superAdminRole = Role::updateOrCreate(['name' => Role::SUPER_ADMIN], [
            'display_name' => 'Super Admin',
            'description' => 'PCS Platform Owner with full administrative access across companies, plans, and trainer sharing.',
        ]);

        Role::updateOrCreate(['name' => Role::ORGANIZATION], [
            'display_name' => 'Organization Admin',
            'description' => 'Organization administrator managing trainers, students, courses, and subscriptions for their tenant.',
        ]);

        Role::updateOrCreate(['name' => Role::TRAINER], [
            'display_name' => 'Trainer',
            'description' => 'Instructor delivering courses, live classes, quizzes, assignments, and evaluations.',
        ]);

        Role::updateOrCreate(['name' => Role::STUDENT], [
            'display_name' => 'Student',
            'description' => 'Learner enrolled in corporate or public training programs.',
        ]);

        // Default PCS Owner Company (required for Super Admin & direct PCS registrations)
        $pcs = Company::updateOrCreate(['company_email' => 'contact@pcslearnsphere.com'], [
            'company_name' => 'Pavitha Consultancy Services (PCS)',
            'company_type' => 'owner',
            'subscription_status' => 'active',
            'subscription_expiry' => now()->addYears(10),
            'status' => 'active',
            'contact_person' => 'Pavitha',
            'phone' => '+91 98400 10001',
            'address' => 'Chennai, India',
            'brand_color' => '#11156B',
        ]);

        // Primary PCS Super Admin account
        User::updateOrCreate(['email' => 'admin@gmail.com'], [
            'company_id' => $pcs->id,
            'role_id' => $superAdminRole->id,
            'name' => 'PCS Super Admin',
            'phone' => '+91 98400 10001',
            'job_title' => 'Platform Administrator',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $settings = [
            ['key' => 'platform_name', 'value' => 'PCS LearnSphere', 'group' => 'branding'],
            ['key' => 'owner_company', 'value' => 'Pavitha Consultancy Services', 'group' => 'branding'],
            ['key' => 'support_email', 'value' => 'support@pcslearnsphere.com', 'group' => 'general'],
            ['key' => 'payment_gateway', 'value' => 'razorpay_test', 'group' => 'payments'],
            ['key' => 'currency', 'value' => 'INR', 'group' => 'payments'],
            ['key' => 'allow_public_student_registration', 'value' => '1', 'group' => 'registration'],
            ['key' => 'allow_organization_registration', 'value' => '1', 'group' => 'registration'],
        ];

        foreach ($settings as $setting) {
            PlatformSetting::updateOrCreate(['key' => $setting['key']], $setting);
        }
    }
}
