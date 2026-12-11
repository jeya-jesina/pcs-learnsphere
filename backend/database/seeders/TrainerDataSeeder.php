<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\Course;
use App\Models\CourseTrainer;
use App\Models\Role;
use App\Models\TrainerAvailability;
use App\Models\User;
use App\Services\CodeGeneratorService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class TrainerDataSeeder extends Seeder
{
    /**
     * Seed realistic trainer profiles (with optional sample PDF resumes and availability)
     * for the Super Admin Trainers Management page.
     */
    public function run(): void
    {
        $trainerRole = Role::firstOrCreate(
            ['name' => Role::TRAINER],
            [
                'display_name' => 'Trainer',
                'description' => 'Instructor delivering courses, live classes, quizzes, assignments, and evaluations.',
            ]
        );

        $ownerCompany = Company::where('company_type', 'owner')->first()
            ?? Company::firstOrFail();

        $passwordHash = Hash::make('Password@123');

        $trainers = [
            [
                'name' => 'Arun Kumar',
                'email' => 'arun.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11001',
                'job_title' => 'Principal AI & Deep Learning Trainer',
                'employment_type' => 'full_time',
                'expertise' => 'Python, Deep Learning, LLMs, GenAI, PyTorch',
                'bio' => '10+ years of industry and corporate training experience in Python, Neural Networks, and Generative AI systems.',
                'availability_notes' => 'Available weekdays (09:30 AM - 06:30 PM IST) and weekend AI bootcamps.',
                'status' => 'active',
                'with_resume' => true,
                'course_role' => 'lead',
            ],
            [
                'name' => 'Divya Krishnan',
                'email' => 'divya.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11002',
                'job_title' => 'Senior Data Science & ML Trainer',
                'employment_type' => 'full_time',
                'expertise' => 'Data Science, Machine Learning, SQL, Power BI',
                'bio' => 'Data science mentor specializing in applied ML pipelines, analytics dashboards, and enterprise workshops.',
                'availability_notes' => 'Available Mon-Fri for morning and afternoon cohorts.',
                'status' => 'active',
                'with_resume' => true,
                'course_role' => 'co_trainer',
            ],
            [
                'name' => 'Senthil Nathan',
                'email' => 'senthil.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11003',
                'job_title' => 'Full-Stack Web Engineering Trainer',
                'employment_type' => 'full_time',
                'expertise' => 'Laravel, PHP, React, MySQL, REST APIs',
                'bio' => 'Full-stack architect training engineering graduates and corporate teams in scalable Laravel and React apps.',
                'availability_notes' => 'Available full-time for college and corporate batches.',
                'status' => 'active',
                'with_resume' => true,
            ],
            [
                'name' => 'Priyadharshini S',
                'email' => 'priya.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11004',
                'job_title' => 'UI/UX & Frontend Design Specialist',
                'employment_type' => 'part_time',
                'expertise' => 'UI/UX Design, Figma, Tailwind CSS, Accessibility',
                'bio' => 'Product designer conducting hands-on design systems and responsive frontend engineering sessions.',
                'availability_notes' => 'Available evenings (06:00 PM - 09:00 PM IST) and Saturdays.',
                'status' => 'active',
                'with_resume' => true,
            ],
            [
                'name' => 'Vigneshwaran M',
                'email' => 'vignesh.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11005',
                'job_title' => 'Cloud & DevOps Lead Trainer',
                'employment_type' => 'full_time',
                'expertise' => 'AWS Cloud, Docker, Kubernetes, Terraform, CI/CD',
                'bio' => 'Certified cloud architect delivering production DevOps, container orchestration, and IaC labs.',
                'availability_notes' => 'Available weekdays for live hands-on cloud labs.',
                'status' => 'active',
                'with_resume' => true,
            ],
            [
                'name' => 'Keerthana Balasubramanian',
                'email' => 'keerthana.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11006',
                'job_title' => 'GenAI & NLP Guest Faculty',
                'employment_type' => 'part_time',
                'expertise' => 'NLP, LangChain, RAG Architectures, Vector Databases',
                'bio' => 'Applied NLP researcher guiding capstone projects on retrieval-augmented generation and LLM evaluation.',
                'availability_notes' => 'Available Tue/Thu evenings and weekend project reviews.',
                'status' => 'active',
                'with_resume' => false,
            ],
            [
                'name' => 'Rajeshwari Venkatesh',
                'email' => 'rajeshwari.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11007',
                'job_title' => 'Enterprise Java & Microservices Trainer',
                'employment_type' => 'full_time',
                'expertise' => 'Java, Spring Boot, Microservices, Apache Kafka',
                'bio' => 'Enterprise backend trainer focused on clean architecture, distributed messaging, and JVM performance.',
                'availability_notes' => 'Available Mon-Fri standard business hours.',
                'status' => 'active',
                'with_resume' => true,
            ],
            [
                'name' => 'Harishankar R',
                'email' => 'harishankar.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11008',
                'job_title' => 'Cybersecurity & AppSec Trainer',
                'employment_type' => 'part_time',
                'expertise' => 'Cybersecurity, Ethical Hacking, Network Security, OWASP',
                'bio' => 'Security consultant leading practical vulnerability assessment and secure coding bootcamps.',
                'availability_notes' => 'Available Mon/Wed/Fri mornings and Saturday workshops.',
                'status' => 'active',
                'with_resume' => false,
            ],
            [
                'name' => 'Nandhini Murugan',
                'email' => 'nandhini.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11009',
                'job_title' => 'MERN Stack & TypeScript Trainer',
                'employment_type' => 'full_time',
                'expertise' => 'Node.js, TypeScript, React, Next.js, MongoDB',
                'bio' => 'JavaScript ecosystem mentor guiding internship cohorts from fundamentals to deployed production apps.',
                'availability_notes' => 'Available full-time for weekday cohorts.',
                'status' => 'active',
                'with_resume' => true,
            ],
            [
                'name' => 'Praveen Kumar K',
                'email' => 'praveen.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11010',
                'job_title' => 'QA Automation Trainer',
                'employment_type' => 'part_time',
                'expertise' => 'Software Testing, Selenium, Playwright, API Testing',
                'bio' => 'Test automation lead teaching end-to-end E2E frameworks, CI test reporting, and API quality gates.',
                'availability_notes' => 'Available weekend sessions and evening doubt-clearing.',
                'status' => 'active',
                'with_resume' => false,
            ],
            [
                'name' => 'Swathi Subramanian',
                'email' => 'swathi.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11011',
                'job_title' => 'Cloud Data Engineering Trainer',
                'employment_type' => 'full_time',
                'expertise' => 'Azure Cloud, Data Engineering, Databricks, PySpark',
                'bio' => 'Big data engineer specializing in lakehouse architectures, ETL orchestration, and distributed Spark.',
                'availability_notes' => 'Available Mon-Fri for corporate upskilling batches.',
                'status' => 'active',
                'with_resume' => true,
            ],
            [
                'name' => 'Manikandan P',
                'email' => 'manikandan.trainer@pcslearnsphere.com',
                'phone' => '+91 98401 11012',
                'job_title' => 'Mobile App Development Trainer',
                'employment_type' => 'part_time',
                'expertise' => 'Flutter, Dart, React Native, Firebase',
                'bio' => 'Cross-platform mobile specialist on temporary sabbatical from active batch allocation.',
                'availability_notes' => 'Currently inactive; resuming next quarter.',
                'status' => 'inactive',
                'with_resume' => false,
            ],
        ];

        $firstCourse = Course::orderBy('id')->first();
        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', Role::SUPER_ADMIN))->first();

        foreach ($trainers as $row) {
            $existing = User::where('email', $row['email'])->first();
            $userCode = $existing?->user_code ?: CodeGeneratorService::trainerCode();

            $resumePath = $existing?->resume_path;
            $resumeName = $existing?->resume_name;

            if (! empty($row['with_resume'])) {
                $slug = Str::slug($row['name']);
                $resumeName = "{$slug}-resume.pdf";
                $resumePath = "trainer_resumes/{$slug}-resume.pdf";
                if (! Storage::disk('local')->exists($resumePath)) {
                    Storage::disk('local')->put($resumePath, $this->buildSampleResumePdf($row, $userCode));
                }
            }

            $trainer = User::updateOrCreate(
                ['email' => $row['email']],
                [
                    'user_code' => $userCode,
                    'company_id' => $ownerCompany->id,
                    'management_type' => 'super_admin_managed',
                    'role_id' => $trainerRole->id,
                    'name' => $row['name'],
                    'phone' => $row['phone'],
                    'job_title' => $row['job_title'],
                    'employment_type' => $row['employment_type'],
                    'expertise' => $row['expertise'],
                    'bio' => $row['bio'],
                    'availability_notes' => $row['availability_notes'],
                    'resume_path' => $resumePath,
                    'resume_name' => $resumeName,
                    'password' => $existing?->password ?: $passwordHash,
                    'status' => $row['status'],
                    'trainer_allocated_at' => $row['status'] === 'active' ? ($existing?->trainer_allocated_at ?? now()) : null,
                    'must_change_password' => false,
                    'email_verified_at' => $existing?->email_verified_at ?? now(),
                ]
            );

            if ($row['status'] === 'active') {
                TrainerAvailability::updateOrCreate(
                    [
                        'trainer_id' => $trainer->id,
                        'available_from' => now()->toDateString(),
                    ],
                    [
                        'company_id' => $ownerCompany->id,
                        'available_to' => now()->addDays(60)->toDateString(),
                        'status' => 'available',
                        'notes' => $row['availability_notes'],
                    ]
                );
            }

            if ($firstCourse && ! empty($row['course_role']) && $superAdmin) {
                CourseTrainer::firstOrCreate(
                    ['course_id' => $firstCourse->id, 'trainer_id' => $trainer->id],
                    ['role_type' => $row['course_role'], 'assigned_by' => $superAdmin->id]
                );
            }
        }
    }

    private function buildSampleResumePdf(array $trainer, string $userCode): string
    {
        $lines = [
            "PCS LearnSphere - Trainer Profile & Resume",
            "Name: {$trainer['name']} ({$userCode})",
            "Role: {$trainer['job_title']}",
            "Employment Type: " . ($trainer['employment_type'] === 'part_time' ? 'Part-Time' : 'Full-Time'),
            "Email: {$trainer['email']} | Phone: {$trainer['phone']}",
            "Core Skills: {$trainer['expertise']}",
            "Summary: {$trainer['bio']}",
        ];

        $textOps = "BT\n/F1 14 Tf\n50 750 Td\n";
        foreach ($lines as $idx => $line) {
            $escaped = str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $line);
            if ($idx === 0) {
                $textOps .= "({$escaped}) Tj\n/F1 10 Tf\n0 -24 Td\n";
            } else {
                $textOps .= "({$escaped}) Tj\n0 -18 Td\n";
            }
        }
        $textOps .= "ET";

        $objects = [];
        $objects[] = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
        $objects[] = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
        $objects[] = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n";
        $objects[] = "4 0 obj\n<< /Length " . strlen($textOps) . " >>\nstream\n{$textOps}\nendstream\nendobj\n";
        $objects[] = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";

        $pdf = "%PDF-1.4\n";
        $offsets = [0];
        foreach ($objects as $obj) {
            $offsets[] = strlen($pdf);
            $pdf .= $obj;
        }
        $xrefOffset = strlen($pdf);
        $pdf .= "xref\n0 " . (count($objects) + 1) . "\n";
        $pdf .= "0000000000 65535 f \n";
        for ($i = 1; $i <= count($objects); $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }
        $pdf .= "trailer\n<< /Size " . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n{$xrefOffset}\n%%EOF\n";

        return $pdf;
    }
}
