<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\EmailLog;
use App\Models\QuizAttempt;
use App\Models\Role;
use App\Models\User;
use App\Rules\IndianPhoneRule;
use App\Services\AuditLogService;
use App\Services\CertificateService;
use App\Services\CodeGeneratorService;
use App\Services\EmailDeliveryService;
use App\Services\TenantAccessService;
use App\Services\TimezoneService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Symfony\Component\HttpFoundation\StreamedResponse;

class OrganizationController extends Controller
{
    public function company(Request $request): JsonResponse
    {
        $company = $request->user()->company()->firstOrFail();

        $usage = [
            'trainers' => User::where('company_id', $company->id)->whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))->count(),
            'students' => User::where('company_id', $company->id)->whereHas('role', fn ($q) => $q->where('name', Role::STUDENT))->count(),
            'batches' => Batch::where(fn ($q) => $q->where('owner_company_id', $company->id)->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $company->id)))
                ->whereIn('status', ['upcoming', 'active'])
                ->count(),
        ];

        return response()->json([
            'organization' => [
                ...$company->toArray(),
                'company_logo_url' => $company->company_logo ? url('/api/storage/' . ltrim($company->company_logo, '/')) : null,
            ],
            'company' => [
                ...$company->toArray(),
                'company_logo_url' => $company->company_logo ? url('/api/storage/' . ltrim($company->company_logo, '/')) : null,
            ],
            'usage' => $usage,
        ]);
    }

    public function updateCompany(Request $request): JsonResponse
    {
        $company = $request->user()->company()->firstOrFail();

        $data = $request->validate([
            'company_name' => ['required', 'string', 'max:255'],
            'contact_person' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', new IndianPhoneRule()],
            'address' => ['required', 'string', 'max:500'],
            'state' => ['nullable', 'string', 'max:100'],
            'district' => ['nullable', 'string', 'max:100'],
            'timezone' => ['nullable', 'string', 'max:64', 'timezone'],
            'registration_number' => ['nullable', 'string', 'max:100'],
            'gst_number' => ['nullable', 'string', 'max:50'],
            'brand_color' => ['nullable', 'string', 'max:20'],
            'company_logo' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp,svg', 'max:2048'],
        ]);

        if ($request->hasFile('company_logo')) {
            $data['company_logo'] = $request->file('company_logo')->store('company_logos', 'public');
        }

        $company->update([
            'company_name' => $data['company_name'],
            'contact_person' => $data['contact_person'],
            'phone' => $data['phone'],
            'address' => $data['address'],
            'state' => array_key_exists('state', $data) ? $data['state'] : $company->state,
            'district' => array_key_exists('district', $data) ? $data['district'] : $company->district,
            'timezone' => array_key_exists('timezone', $data)
                ? ($data['timezone'] ?: TimezoneService::inferFromLocation($data['state'] ?? $company->state, $data['district'] ?? $company->district, $data['address']))
                : ($company->timezone ?: TimezoneService::inferFromLocation($data['state'] ?? $company->state, $data['district'] ?? $company->district, $data['address'])),
            'registration_number' => $data['registration_number'] ?? $company->registration_number,
            'gst_number' => $data['gst_number'] ?? $company->gst_number,
            'brand_color' => $data['brand_color'] ?? $company->brand_color,
            'company_logo' => $data['company_logo'] ?? $company->company_logo,
        ]);

        AuditLogService::record('organization.updated', 'Organization profile updated.', $request->user()->id, $company->id, null, null, [], $request);

        $fresh = $company->fresh();
        $payload = [
            ...$fresh->toArray(),
            'company_logo_url' => $fresh->company_logo ? url('/api/storage/' . ltrim($fresh->company_logo, '/')) : null,
        ];

        return response()->json([
            'message' => 'Organization profile updated.',
            'organization' => $payload,
            'company' => $payload,
        ]);
    }

    public function users(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;
        $role = $request->string('role')->toString();

        $users = User::with([
            'role:id,name,display_name',
            'course:id,title,course_code',
            'enrollments:id,user_id,course_id,batch_id,status,progress_percent',
            'enrollments.course:id,title,course_code',
            'enrollments.batch:id,name,batch_code,schedule_summary',
        ])
            ->withCount(['enrollments'])
            ->where('company_id', $companyId)
            ->when($role, fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', $role)))
            ->latest()
            ->get()
            ->map(function (User $member) {
                if ($member->role?->name === Role::TRAINER) {
                    return [
                        'id' => $member->id,
                        'user_code' => $member->user_code,
                        'name' => $member->name,
                        'role' => $member->role?->toArray(),
                    ];
                }
                return $member->toArray();
            });

        return response()->json(['users' => $users]);
    }

    public function storeUser(Request $request): JsonResponse
    {
        $orgAdmin = $request->user()->load('company');
        $company = $orgAdmin->company;

        if ($request->input('role') === Role::TRAINER) {
            return response()->json([
                'message' => 'Organizations cannot create Trainers. Only PCS Super Admin creates and allocates Trainers.',
            ], 403);
        }

        $data = $request->validate([
            'role' => ['required', Rule::in([Role::STUDENT])],
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            ...User::studentFieldValidationRules(true, true),
            'job_title' => ['nullable', 'string', 'max:120'],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
            'password' => ['nullable', Password::min(8)],
        ], User::studentFieldValidationMessages());

        $course = Course::where('id', $data['course_id'])->where('status', 'published')->first();
        if (! $course) {
            return response()->json(['message' => 'Selected course must be an active published course created by PCS Super Admin.'], 422);
        }

        $role = Role::where('name', Role::STUDENT)->firstOrFail();
        $plainPassword = ! empty($data['password']) ? $data['password'] : CodeGeneratorService::properPassword($data['name']);
        $prefix = $company->organization_code ?? $company->vendor_code ?? 'ORG';

        $user = DB::transaction(function () use ($data, $orgAdmin, $company, $role, $plainPassword, $prefix, $course) {
            $user = User::create([
                'user_code' => CodeGeneratorService::userCode($prefix, Role::STUDENT),
                'company_id' => $orgAdmin->company_id,
                'management_type' => $orgAdmin->institution_id ? 'institution' : 'organization',
                'institution_id' => $orgAdmin->institution_id,
                'role_id' => $role->id,
                'name' => $data['name'],
                'email' => strtolower(trim($data['email'])),
                'phone' => $data['phone'],
                'college_name' => $data['college_name'],
                'degree' => $data['degree'],
                'purpose_of_joining' => $data['purpose_of_joining'],
                'course_id' => $course->id,
                'job_title' => $data['job_title'] ?? 'Learner',
                'password' => Hash::make($plainPassword),
                'status' => $data['status'] ?? 'active',
                'must_change_password' => false,
                'email_verified_at' => now(),
            ]);

            Enrollment::firstOrCreate(
                ['user_id' => $user->id, 'course_id' => $course->id],
                [
                    'company_id' => $company->id,
                    'status' => 'pending',
                    'requested_at' => now(),
                ]
            );

            return $user;
        });

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $loginUrl = "{$frontendUrl}/login";

        $emailResult = TenantAccessService::sendMailSafe(
            $user->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — {$company->company_name} Student ID & Credentials",
                recipientName: $user->name,
                heading: 'Your Student Account is Active',
                lines: [
                    "You have been registered under {$company->company_name} on PCS LearnSphere for Course: {$course->title}.",
                    "Sign in using your Student ID ({$user->user_code}) and the password below. Do NOT use email as your login username.",
                ],
                actionLabel: 'Sign In to PCS LearnSphere',
                actionUrl: $loginUrl,
                highlightBox: "Student ID: {$user->user_code}\nOrganization: {$company->company_name}\nCourse: {$course->title}\nPassword: {$plainPassword}\nLogin URL: {$loginUrl}"
            ),
            'student_created',
            [
                'company_id' => $company->id,
                'recipient_user_id' => $user->id,
                'related_type' => User::class,
                'related_id' => $user->id,
            ]
        );

        TenantAccessService::notifySuperAdmins(
            'New Organization Student Ready for Batch Allocation',
            "{$company->company_name} registered student {$user->name} ({$user->user_code}) for {$course->title}.",
            'info',
            '/super-admin/batches'
        );

        AuditLogService::record(
            'organization.student_created',
            "Organization created student {$user->user_code} for course {$course->title}.",
            $orgAdmin->id,
            $company->id,
            User::class,
            $user->id,
            ['role' => Role::STUDENT, 'course_id' => $course->id, 'email_status' => $emailResult['status']],
            $request
        );

        $msg = $emailResult['sent']
            ? "Student added (ID: {$user->user_code}) and credentials emailed."
            : "Student added (ID: {$user->user_code}), but email delivery needs attention: " . ($emailResult['message'] ?? 'Check Email Logs.');

        return response()->json([
            'message' => $msg,
            'email_delivery' => $emailResult,
            'user' => $user->load(['role', 'course:id,title,course_code']),
        ], 201);
    }

    public function updateUser(Request $request, User $user): JsonResponse
    {
        $orgAdmin = $request->user();
        if ((int) $user->company_id !== (int) $orgAdmin->company_id) {
            return response()->json(['message' => 'Forbidden: user belongs to another organization.'], 403);
        }

        $user->load('role');
        if ($user->role?->name !== Role::STUDENT) {
            return response()->json(['message' => 'Organizations can only manage their own Students.'], 403);
        }

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            ...User::studentFieldValidationRules(true, false),
            'job_title' => ['nullable', 'string', 'max:120'],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
        ], User::studentFieldValidationMessages());

        $user->update([
            'name' => $data['name'],
            'email' => strtolower(trim($data['email'])),
            'phone' => $data['phone'] ?? $user->phone,
            'college_name' => $data['college_name'] ?? $user->college_name,
            'degree' => $data['degree'] ?? $user->degree,
            'purpose_of_joining' => $data['purpose_of_joining'] ?? $user->purpose_of_joining,
            'course_id' => array_key_exists('course_id', $data) && $data['course_id'] ? (int) $data['course_id'] : $user->course_id,
            'job_title' => $data['job_title'] ?? $user->job_title,
            'status' => $data['status'] ?? $user->status,
        ]);

        if (($data['status'] ?? $user->status) !== 'active') {
            $user->tokens()->delete();
        }

        AuditLogService::record('organization.user_updated', "Organization updated student {$user->user_code}.", $orgAdmin->id, $orgAdmin->company_id, User::class, $user->id, [], $request);

        return response()->json([
            'message' => 'Student details updated.',
            'user' => $user->fresh(['role', 'course:id,title,course_code']),
        ]);
    }

    public function resendCredentials(Request $request, User $user): JsonResponse
    {
        $orgAdmin = $request->user()->load('company');
        if ((int) $user->company_id !== (int) $orgAdmin->company_id || $user->role?->name !== Role::STUDENT) {
            return response()->json(['message' => 'Forbidden: you can only reset/resend credentials for your own Students.'], 403);
        }

        $tempPassword = CodeGeneratorService::properPassword($user->name);
        $user->update([
            'password' => Hash::make($tempPassword),
            'must_change_password' => false,
        ]);

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $loginUrl = "{$frontendUrl}/login";

        $emailResult = TenantAccessService::sendMailSafe(
            $user->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — Student Login ID & Password ({$user->user_code})",
                recipientName: $user->name,
                heading: 'Student Access Reset / Credential Delivery',
                lines: [
                    "{$orgAdmin->company->company_name} has issued fresh login credentials for your PCS LearnSphere Student account.",
                    "Sign in using your Student ID ({$user->user_code}) and the password below.",
                ],
                actionLabel: 'Sign In to PCS LearnSphere',
                actionUrl: $loginUrl,
                highlightBox: "Student ID: {$user->user_code}\nPassword: {$tempPassword}\nLogin URL: {$loginUrl}"
            ),
            'student_credentials_resent',
            ['company_id' => $orgAdmin->company_id, 'recipient_user_id' => $user->id, 'related_type' => User::class, 'related_id' => $user->id]
        );

        AuditLogService::record('organization.student_credentials_resent', "Organization triggered credential reset email for {$user->user_code}.", $orgAdmin->id, $orgAdmin->company_id, User::class, $user->id, ['email_status' => $emailResult['status']], $request);

        return response()->json([
            'message' => $emailResult['sent']
                ? "Fresh password setup credentials emailed to {$user->name} ({$user->user_code})."
                : 'Credential reset failed to send via SMTP: ' . ($emailResult['message'] ?? 'Check Email Logs.'),
            'email_delivery' => $emailResult,
            'student_code' => $user->user_code,
        ], $emailResult['sent'] ? 200 : 422);
    }

    public function certificateTemplate(Request $request): JsonResponse
    {
        $company = $request->user()->company()->firstOrFail();

        return response()->json([
            'certificate_template' => $company->certificate_template ?? [
                'enabled' => false,
                'mode' => 'template',
                'preset_id' => 'pcs_classic',
                'issuer_name' => '',
                'title' => 'Certificate of Completion',
                'subtitle' => 'has successfully completed',
                'signatory_name' => '',
                'signatory_title' => '',
                'accent_color' => '#11156B',
                'footer_text' => '',
                'show_company_name' => true,
                'hide_pcs_branding' => false,
                'custom_background_path' => null,
                'custom_background_url' => null,
                'custom_logo_path' => null,
                'custom_logo_url' => null,
            ],
            'company_name' => $company->company_name,
            'company_logo_url' => $company->company_logo ? url('/api/storage/' . ltrim($company->company_logo, '/')) : null,
        ]);
    }

    public function updateCertificateTemplate(Request $request): JsonResponse
    {
        $orgAdmin = $request->user();
        $company = $orgAdmin->company()->firstOrFail();

        $data = $request->validate([
            'enabled' => ['sometimes', 'boolean'],
            'mode' => ['nullable', Rule::in(['template', 'custom'])],
            'preset_id' => ['nullable', 'string', 'max:64'],
            'issuer_name' => ['nullable', 'string', 'max:160'],
            'title' => ['nullable', 'string', 'max:120'],
            'subtitle' => ['nullable', 'string', 'max:250'],
            'signatory_name' => ['nullable', 'string', 'max:120'],
            'signatory_title' => ['nullable', 'string', 'max:120'],
            'accent_color' => ['nullable', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'footer_text' => ['nullable', 'string', 'max:180'],
            'show_company_name' => ['sometimes', 'boolean'],
            'hide_pcs_branding' => ['sometimes', 'boolean'],
            'remove_custom_background' => ['sometimes', 'boolean'],
            'remove_custom_logo' => ['sometimes', 'boolean'],
            'custom_background' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:5120'],
            'custom_logo' => ['nullable', 'file', 'mimes:png,jpg,jpeg,webp,svg', 'max:2048'],
        ]);

        $existing = is_array($company->certificate_template) ? $company->certificate_template : [];
        $bgPath = $existing['custom_background_path'] ?? null;
        $logoPath = $existing['custom_logo_path'] ?? null;

        if ($request->boolean('remove_custom_background') && $bgPath) {
            Storage::disk('public')->delete($bgPath);
            $bgPath = null;
        }
        if ($request->hasFile('custom_background')) {
            if ($bgPath) {
                Storage::disk('public')->delete($bgPath);
            }
            $bgPath = $request->file('custom_background')->store('certificate_templates', 'public');
        }

        if ($request->boolean('remove_custom_logo') && $logoPath) {
            Storage::disk('public')->delete($logoPath);
            $logoPath = null;
        }
        if ($request->hasFile('custom_logo')) {
            if ($logoPath) {
                Storage::disk('public')->delete($logoPath);
            }
            $logoPath = $request->file('custom_logo')->store('certificate_templates', 'public');
        }

        $template = [
            'enabled' => $request->has('enabled') ? $request->boolean('enabled') : true,
            'mode' => $data['mode'] ?? ($existing['mode'] ?? 'template'),
            'preset_id' => $data['preset_id'] ?? ($existing['preset_id'] ?? 'pcs_classic'),
            'issuer_name' => trim((string) ($data['issuer_name'] ?? '')),
            'title' => trim((string) ($data['title'] ?? '')),
            'subtitle' => trim((string) ($data['subtitle'] ?? '')),
            'signatory_name' => trim((string) ($data['signatory_name'] ?? '')),
            'signatory_title' => trim((string) ($data['signatory_title'] ?? '')),
            'accent_color' => $data['accent_color'] ?? '#11156B',
            'footer_text' => trim((string) ($data['footer_text'] ?? '')),
            'show_company_name' => $request->has('show_company_name') ? $request->boolean('show_company_name') : true,
            'hide_pcs_branding' => $request->has('hide_pcs_branding') ? $request->boolean('hide_pcs_branding') : false,
            'custom_background_path' => $bgPath,
            'custom_background_url' => $bgPath ? url('/api/storage/' . ltrim($bgPath, '/')) : null,
            'custom_logo_path' => $logoPath,
            'custom_logo_url' => $logoPath ? url('/api/storage/' . ltrim($logoPath, '/')) : null,
        ];

        $company->update(['certificate_template' => $template]);

        Certificate::where('company_id', $company->id)
            ->get()
            ->each(fn (Certificate $cert) => CertificateService::generateAndStorePdf($cert));

        AuditLogService::record(
            'organization.certificate_template_updated',
            'Organization certificate customization updated.',
            $orgAdmin->id,
            $company->id,
            null,
            null,
            ['enabled' => $template['enabled'], 'mode' => $template['mode']],
            $request
        );

        return response()->json([
            'message' => 'Certificate customization saved.',
            'certificate_template' => $template,
        ]);
    }

    public function resetCertificateTemplate(Request $request): JsonResponse
    {
        $orgAdmin = $request->user();
        $company = $orgAdmin->company()->firstOrFail();

        $existing = is_array($company->certificate_template) ? $company->certificate_template : [];
        if (! empty($existing['custom_background_path'])) {
            Storage::disk('public')->delete($existing['custom_background_path']);
        }
        if (! empty($existing['custom_logo_path'])) {
            Storage::disk('public')->delete($existing['custom_logo_path']);
        }

        $company->update(['certificate_template' => null]);

        Certificate::where('company_id', $company->id)
            ->get()
            ->each(fn (Certificate $cert) => CertificateService::generateAndStorePdf($cert));

        AuditLogService::record(
            'organization.certificate_template_reset',
            'Organization certificate reset to default PCS template.',
            $orgAdmin->id,
            $company->id,
            null,
            null,
            [],
            $request
        );

        return response()->json([
            'message' => 'Certificate template reset to default design.',
            'certificate_template' => null,
        ]);
    }

    public function shareCertificate(Request $request, Certificate $certificate): JsonResponse
    {
        $orgAdmin = $request->user()->load('company');
        if ((int) $certificate->company_id !== (int) $orgAdmin->company_id) {
            return response()->json(['message' => 'Forbidden: certificate belongs to another organization.'], 403);
        }

        if ($certificate->status !== 'valid') {
            return response()->json(['message' => 'Only valid certificates can be shared with students.'], 422);
        }

        $certificate->loadMissing(['user', 'course']);
        $certificate->update([
            'released_to_student' => true,
            'released_at' => $certificate->released_at ?? now(),
            'shared_by_vendor_id' => $orgAdmin->id,
            'shared_by_vendor_at' => now(),
        ]);

        if ($certificate->user) {
            TenantAccessService::notify(
                $certificate->user_id,
                'Certificate Shared by Your Organization',
                "Your certificate ({$certificate->certificate_number}) for {$certificate->course?->title} has been shared by {$orgAdmin->company->company_name}.",
                'certificate_issued',
                '/student/certificates',
                $orgAdmin->company_id,
                false
            );
            $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
            TenantAccessService::sendMailSafe(
                $certificate->user->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — Your Certificate for {$certificate->course?->title}",
                    recipientName: $certificate->user->name,
                    heading: 'Your Course Certificate is Available',
                    lines: [
                        "{$orgAdmin->company->company_name} has shared your verified PCS LearnSphere completion certificate.",
                        "Certificate ID: {$certificate->certificate_number}",
                    ],
                    actionLabel: 'View Certificate',
                    actionUrl: "{$frontendUrl}/student/certificates",
                    highlightBox: "Certificate ID: {$certificate->certificate_number}\nCourse: {$certificate->course?->title}\nStart Date: " . ($certificate->start_date?->format('d M Y') ?? '—') . "\nEnd Date: " . ($certificate->end_date?->format('d M Y') ?? '—')
                ),
                'certificate_shared_to_student',
                ['company_id' => $orgAdmin->company_id, 'recipient_user_id' => $certificate->user_id, 'related_type' => Certificate::class, 'related_id' => $certificate->id]
            );
        }

        AuditLogService::record('certificate.organization_shared', "Organization shared certificate {$certificate->certificate_number} with student.", $orgAdmin->id, $orgAdmin->company_id, Certificate::class, $certificate->id, [], $request);

        return response()->json([
            'message' => 'Certificate shared with student and email notification sent.',
            'certificate' => $certificate->fresh(['user:id,user_code,name', 'course:id,title']),
        ]);
    }

    public function userDetails(Request $request, User $user): JsonResponse
    {
        $orgAdmin = $request->user()->load('role');
        $user->load('role');
        if ((int) $user->company_id !== (int) $orgAdmin->company_id || $user->role?->name === Role::SUPER_ADMIN) {
            return response()->json(['message' => 'Forbidden: user belongs to another organization.'], 403);
        }
        if ($user->role?->name === Role::TRAINER) {
            return response()->json([
                'user' => TenantAccessService::sanitizeTrainerForViewer($user, $orgAdmin),
            ]);
        }

        return app(SuperAdminController::class)->userDetails($request, $user);
    }

    public function emailLogs(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;
        $logs = EmailLog::with(['recipient:id,user_code,name,email'])
            ->where('company_id', $companyId)
            ->latest()
            ->take(100)
            ->get();

        return response()->json([
            'email_logs' => $logs,
            'diagnostics' => EmailDeliveryService::diagnostics(),
        ]);
    }

    public function resendEmailLog(Request $request, EmailLog $emailLog): JsonResponse
    {
        if ((int) $emailLog->company_id !== (int) $request->user()->company_id) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $result = EmailDeliveryService::resend($emailLog, $request->user());

        return response()->json([
            'message' => $result['sent']
                ? 'Email resent successfully.'
                : 'Email resend did not complete via SMTP: ' . ($result['message'] ?? 'Check SMTP settings.'),
            'email_delivery' => $result,
            'email_log' => $result['email_log'],
        ], $result['sent'] ? 200 : 422);
    }

    public function bulkImportUsers(Request $request): JsonResponse
    {
        $orgAdmin = $request->user()->load('company');
        $company = $orgAdmin->company;

        $data = $request->validate([
            'members' => ['required', 'array', 'min:1', 'max:100'],
            'members.*.role' => ['sometimes', Rule::in([Role::STUDENT])],
            'members.*.name' => ['required', 'string', 'max:255'],
            'members.*.email' => ['required', 'email', 'max:255'],
            'members.*.phone' => ['required', 'string', new IndianPhoneRule()],
            'members.*.college_name' => ['nullable', 'string', 'max:255'],
            'members.*.degree' => ['nullable', 'string', 'max:120'],
            'members.*.purpose_of_joining' => ['nullable', Rule::in(User::PURPOSES_OF_JOINING)],
            'members.*.course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'members.*.job_title' => ['nullable', 'string', 'max:120'],
        ]);

        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();
        $created = [];
        $skipped = [];

        foreach ($data['members'] as $row) {
            if (User::where('email', $row['email'])->exists()) {
                $skipped[] = ['email' => $row['email'], 'reason' => 'Email already exists'];
                continue;
            }

            $tempPassword = CodeGeneratorService::properPassword($row['name']);
            $user = User::create([
                'user_code' => CodeGeneratorService::studentCode(),
                'company_id' => $company->id,
                'management_type' => $orgAdmin->institution_id ? 'institution' : 'organization',
                'institution_id' => $orgAdmin->institution_id,
                'role_id' => $studentRole->id,
                'name' => $row['name'],
                'email' => strtolower(trim($row['email'])),
                'phone' => $row['phone'] ?? null,
                'college_name' => $row['college_name'] ?? null,
                'degree' => $row['degree'] ?? null,
                'purpose_of_joining' => $row['purpose_of_joining'] ?? 'Internship',
                'course_id' => $row['course_id'] ?? null,
                'job_title' => $row['job_title'] ?? 'Learner',
                'password' => Hash::make($tempPassword),
                'status' => 'active',
                'must_change_password' => false,
                'email_verified_at' => now(),
            ]);

            TenantAccessService::sendMailSafe(
                $user->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — {$company->company_name} Student Credentials",
                    recipientName: $user->name,
                    heading: 'Your Student Account Has Been Created',
                    lines: [
                        "Welcome to {$company->company_name} on PCS LearnSphere.",
                        "Sign in using your Student ID ({$user->user_code}) and password below.",
                    ],
                    actionLabel: 'Sign In',
                    actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login',
                    highlightBox: "Student ID: {$user->user_code}\nPassword: {$tempPassword}"
                ),
                'student_created',
                ['company_id' => $company->id, 'recipient_user_id' => $user->id, 'related_type' => User::class, 'related_id' => $user->id]
            );

            $created[] = $user;
        }

        AuditLogService::record('organization.bulk_import', 'Bulk imported ' . count($created) . ' students.', $orgAdmin->id, $company->id, null, null, ['skipped' => count($skipped)], $request);

        return response()->json([
            'message' => count($created) . ' student(s) imported, ' . count($skipped) . ' skipped.',
            'created_count' => count($created),
            'skipped' => $skipped,
        ], 201);
    }

    public function updateUserStatus(Request $request, User $user): JsonResponse
    {
        if ((int) $user->company_id !== (int) $request->user()->company_id) {
            return response()->json(['message' => 'Forbidden: user belongs to another organization.'], 403);
        }

        if ($user->id === $request->user()->id) {
            return response()->json(['message' => 'Cannot change your own status.'], 422);
        }

        $user->load('role');
        if ($user->role?->name !== Role::STUDENT) {
            return response()->json(['message' => 'Organizations can only manage status for their own Students.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'inactive'])],
        ]);

        $user->update(['status' => $data['status']]);
        if ($data['status'] !== 'active') {
            $user->tokens()->delete();
        }

        AuditLogService::record('organization.user_status_updated', "Member {$user->email} marked {$data['status']}.", $request->user()->id, $request->user()->company_id, User::class, $user->id, [], $request);

        return response()->json(['message' => 'Member status updated.', 'user' => $user->load('role')]);
    }

    public function enrollments(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;

        $enrollments = Enrollment::with([
            'user:id,user_code,name,email',
            'course:id,title,price,duration',
            'batch:id,name,batch_code',
        ])
            ->where('company_id', $companyId)
            ->latest()
            ->get();

        return response()->json(['enrollments' => $enrollments]);
    }

    public function enrollStudent(Request $request): JsonResponse
    {
        return response()->json([
            'message' => 'Batch allocation is managed exclusively by PCS Super Admin.',
        ], 403);
    }

    public function courseOfferings(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;

        $offerings = CompanyCourseOffering::with(['course.category:id,name', 'course.company:id,company_name', 'course.trainers:id,user_code,name'])
            ->where('company_id', $companyId)
            ->latest()
            ->get();

        $offeredIds = $offerings->where('is_enabled', true)->pluck('course_id');

        $catalogCourses = Course::with(['category:id,name', 'company:id,company_name', 'trainers:id,user_code,name'])
            ->withCount(['modules', 'lessons', 'batches'])
            ->where('status', 'published')
            ->where(fn ($q) => $q->where('is_public', true)->orWhereIn('id', $offeredIds)->orWhere('company_id', $companyId))
            ->latest()
            ->get();

        return response()->json([
            'offerings' => $offerings,
            'available_courses' => $catalogCourses,
        ]);
    }

    public function upsertCourseOffering(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin manages courses and course availability.'], 403);
        }
        $targetCompanyId = (int) $request->integer('company_id');

        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'schedule_summary' => ['nullable', 'string', 'max:255'],
            'requires_approval' => ['sometimes', 'boolean'],
            'is_enabled' => ['sometimes', 'boolean'],
            'max_seats' => ['nullable', 'integer', 'min:1'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        $offering = CompanyCourseOffering::updateOrCreate(
            ['company_id' => $targetCompanyId, 'course_id' => $course->id],
            [
                'schedule_summary' => $data['schedule_summary'] ?? null,
                'requires_approval' => $data['requires_approval'] ?? true,
                'is_enabled' => $data['is_enabled'] ?? true,
                'max_seats' => $data['max_seats'] ?? null,
                'starts_at' => $data['starts_at'] ?? null,
                'ends_at' => $data['ends_at'] ?? null,
            ]
        );

        AuditLogService::record('offering.saved', "Course availability saved for {$course->title}.", $user->id, $targetCompanyId, CompanyCourseOffering::class, $offering->id, [], $request);

        return response()->json([
            'message' => 'Organization course availability saved.',
            'offering' => $offering->load(['course:id,title', 'company:id,company_name']),
        ], 201);
    }

    public function reports(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;
        $companyBatchIds = Batch::where('owner_company_id', $companyId)
            ->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $companyId))
            ->pluck('id');

        $courses = Course::whereHas('enrollments', fn ($q) => $q->where('company_id', $companyId))
            ->orWhereIn('id', CompanyCourseOffering::where('company_id', $companyId)->where('is_enabled', true)->pluck('course_id'))
            ->get()
            ->map(function (Course $course) use ($companyId) {
                $compEnrollments = Enrollment::where('course_id', $course->id)->where('company_id', $companyId);
                $avgProgress = (int) round((clone $compEnrollments)->avg('progress_percent') ?? 0);
                return [
                    'id' => $course->id,
                    'title' => $course->title,
                    'course_code' => $course->course_code,
                    'status' => $course->status,
                    'enrollments_count' => (clone $compEnrollments)->count(),
                    'average_progress' => $avgProgress,
                ];
            });

        $companyStudentIds = User::where('company_id', $companyId)
            ->whereHas('role', fn ($q) => $q->where('name', Role::STUDENT))
            ->pluck('id');

        $attendanceSummary = Attendance::whereIn('student_id', $companyStudentIds->isEmpty() ? [0] : $companyStudentIds)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        $quizAvg = (float) round(QuizAttempt::whereIn('student_id', $companyStudentIds->isEmpty() ? [0] : $companyStudentIds)->avg('percentage') ?? 0, 2);

        return response()->json([
            'courses_performance' => $courses,
            'total_enrollments' => Enrollment::where('company_id', $companyId)->count(),
            'completed_enrollments' => Enrollment::where('company_id', $companyId)->where('status', 'completed')->count(),
            'pending_enrollments' => Enrollment::where('company_id', $companyId)->where('status', 'pending')->count(),
            'certificates_count' => Certificate::where('company_id', $companyId)->where('status', 'valid')->count(),
            'active_batches' => Batch::whereIn('id', $companyBatchIds)->count(),
            'attendance_summary' => $attendanceSummary,
            'average_quiz_score' => $quizAvg,
            'pending_assignments_count' => AssignmentSubmission::whereIn('student_id', $companyStudentIds->isEmpty() ? [0] : $companyStudentIds)->where('status', 'submitted')->count(),
        ]);
    }

    public function exportReportCsv(Request $request): StreamedResponse
    {
        $companyId = $request->user()->company_id;
        $enrollments = Enrollment::with(['user:id,user_code,name,email', 'course:id,title', 'batch:id,name'])
            ->where('company_id', $companyId)
            ->latest()
            ->get();

        return response()->streamDownload(function () use ($enrollments) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Student ID', 'Student Name', 'Email', 'Course', 'Batch', 'Status', 'Progress %', 'Enrolled At']);
            foreach ($enrollments as $e) {
                fputcsv($out, [
                    $e->user?->user_code ?? ('USR-' . $e->user_id),
                    $e->user?->name,
                    $e->user?->email,
                    $e->course?->title,
                    $e->batch?->name ?? 'Unassigned',
                    $e->status,
                    $e->progress_percent,
                    optional($e->enrolled_at)->toDateString() ?? '',
                ]);
            }
            fclose($out);
        }, 'organization-enrollments-report.csv', ['Content-Type' => 'text/csv']);
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $logs = AuditLog::with('user:id,name,email,user_code')
            ->where('company_id', $request->user()->company_id)
            ->latest('created_at')
            ->take(80)
            ->get();

        return response()->json(['audit_logs' => $logs]);
    }
}
