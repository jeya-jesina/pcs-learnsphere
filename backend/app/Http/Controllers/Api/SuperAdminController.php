<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseDiscussion;
use App\Models\CourseFeedback;
use App\Models\CourseTrainer;
use App\Models\DailyTaskSubmission;
use App\Models\EmailLog;
use App\Models\Enrollment;
use App\Models\Institution;
use App\Models\LiveClass;
use App\Models\PlatformSetting;
use App\Models\Quiz;
use App\Models\QuizAttempt;
use App\Models\Role;
use App\Models\StudentLeave;
use App\Models\TrainerAssignment;
use App\Models\TrainerLeave;
use App\Models\User;
use App\Rules\IndianPhoneRule;
use App\Services\AttendanceReportService;
use App\Services\AuditLogService;
use App\Services\BatchScheduleConflictService;
use App\Services\CodeGeneratorService;
use App\Services\EmailDeliveryService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use App\Services\TimezoneService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SuperAdminController extends Controller
{
    private const TRAINER_DOCUMENTS = [
        'resume' => [
            'path_col' => 'resume_path',
            'name_col' => 'resume_name',
            'dir' => 'trainer_resumes',
            'label' => 'Trainer resume',
        ],
        'aadhaar_card' => [
            'path_col' => 'aadhaar_card_path',
            'name_col' => 'aadhaar_card_name',
            'dir' => 'trainer_documents',
            'label' => 'Aadhaar card',
        ],
        'pan_card' => [
            'path_col' => 'pan_card_path',
            'name_col' => 'pan_card_name',
            'dir' => 'trainer_documents',
            'label' => 'PAN card',
        ],
        'course_certificate' => [
            'path_col' => 'course_certificate_path',
            'name_col' => 'course_certificate_name',
            'dir' => 'trainer_documents',
            'label' => 'Course certificate',
        ],
    ];

    /**
     * @return array<string, array<int, string>>
     */
    private function trainerDocumentValidationRules(): array
    {
        $rules = [];
        foreach (array_keys(self::TRAINER_DOCUMENTS) as $field) {
            $rules[$field] = ['nullable', 'file', 'mimes:pdf,doc,docx,png,jpg,jpeg', 'max:10240'];
        }
        return $rules;
    }

    /**
     * @return array<string, string|null>
     */
    private function extractUploadedTrainerDocuments(Request $request, ?User $existingUser = null): array
    {
        $values = [];
        foreach (self::TRAINER_DOCUMENTS as $field => $meta) {
            $pathCol = $meta['path_col'];
            $nameCol = $meta['name_col'];
            if ($request->hasFile($field)) {
                $file = $request->file($field);
                $values[$pathCol] = $file->store($meta['dir'], 'local');
                $values[$nameCol] = $file->getClientOriginalName();
            } else {
                $values[$pathCol] = $existingUser?->{$pathCol};
                $values[$nameCol] = $existingUser?->{$nameCol};
            }
        }
        return $values;
    }

    public function companies(Request $request): JsonResponse
    {
        $status = $request->string('status')->toString();
        $companyType = $request->string('company_type')->toString();
        $search = $request->string('search')->toString();

        $companies = Company::query()
            ->withCount([
                'users as trainers_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::TRAINER)),
                'users as students_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::STUDENT)),
                'users as admins_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::ORGANIZATION)),
                'courses',
                'batches',
            ])
            ->when($status, fn ($q) => $q->where('status', $status))
            ->when(in_array($companyType, ['owner', 'organization'], true), fn ($q) => $q->where('company_type', $companyType))
            ->when($search, fn ($q) => $q->where(function ($sub) use ($search) {
                $sub->where('company_name', 'like', "%{$search}%")
                    ->orWhere('company_email', 'like', "%{$search}%")
                    ->orWhere('organization_code', 'like', "%{$search}%")
                    ->orWhere('vendor_code', 'like', "%{$search}%");
            }))
            ->when(
                $companyType === 'organization',
                fn ($q) => $q->orderByRaw('CASE WHEN organization_number IS NULL THEN 1 ELSE 0 END')
                    ->orderBy('organization_number')
                    ->orderBy('company_name'),
                fn ($q) => $q->orderByRaw("CASE WHEN company_type = 'owner' THEN 0 ELSE 1 END")
                    ->latest()
            )
            ->get()
            ->map(function (Company $c) {
                return [
                    ...$c->toArray(),
                    'company_logo_url' => $c->company_logo ? url('/api/storage/' . ltrim($c->company_logo, '/')) : null,
                ];
            });

        return response()->json(['companies' => $companies, 'organizations' => $companies]);
    }

    public function storeCompany(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_name' => ['required', 'string', 'max:255'],
            'organization_type' => ['nullable', Rule::in(['Institution', 'College Management', 'College', 'University', 'Company', 'Training Partner', 'Other'])],
            'company_email' => ['required', 'email', 'max:255', 'unique:companies,company_email', 'unique:users,email'],
            'contact_person' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', new IndianPhoneRule()],
            'address' => ['required', 'string', 'max:500'],
            'state' => ['nullable', 'string', 'max:100'],
            'district' => ['nullable', 'string', 'max:100'],
            'timezone' => ['nullable', 'string', 'max:64', 'timezone'],
            'registration_number' => ['nullable', 'string', 'max:100'],
            'gst_number' => ['nullable', 'string', 'max:50'],
            'status' => ['sometimes', Rule::in(['active', 'suspended'])],
            'brand_color' => ['nullable', 'string', 'max:20'],
            'company_logo' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp,svg', 'max:2048'],
        ]);

        $orgRole = Role::where('name', Role::ORGANIZATION)->firstOrFail();
        $logoPath = $request->hasFile('company_logo')
            ? $request->file('company_logo')->store('company_logos', 'public')
            : null;

        $tempPassword = CodeGeneratorService::properPassword($data['company_name']);

        [$company, $orgAdmin] = DB::transaction(function () use ($data, $orgRole, $logoPath, $tempPassword) {
            $orgIdentity = CodeGeneratorService::allocateNextOrganizationIdentity();

            $company = Company::create([
                'vendor_code' => $orgIdentity['organization_code'],
                'organization_number' => $orgIdentity['organization_number'],
                'organization_code' => $orgIdentity['organization_code'],
                'company_name' => $data['company_name'],
                'company_email' => $data['company_email'],
                'company_logo' => $logoPath,
                'company_type' => 'organization',
                'organization_type' => $data['organization_type'] ?? 'Organization',
                'subscription_status' => 'active',
                'status' => ($data['status'] ?? 'active') === 'suspended' ? 'suspended' : 'active',
                'contact_person' => $data['contact_person'],
                'phone' => $data['phone'],
                'address' => $data['address'],
                'state' => $data['state'] ?? null,
                'district' => $data['district'] ?? null,
                'timezone' => ! empty($data['timezone'])
                    ? $data['timezone']
                    : TimezoneService::inferFromLocation($data['state'] ?? null, $data['district'] ?? null, $data['address']),
                'registration_number' => $data['registration_number'] ?? null,
                'gst_number' => $data['gst_number'] ?? null,
                'brand_color' => $data['brand_color'] ?? '#2638A8',
            ]);

            $orgAdmin = User::create([
                'user_code' => CodeGeneratorService::userCode($orgIdentity['organization_code'], Role::ORGANIZATION),
                'company_id' => $company->id,
                'management_type' => 'organization',
                'role_id' => $orgRole->id,
                'name' => $data['contact_person'],
                'email' => $data['company_email'],
                'phone' => $data['phone'],
                'job_title' => 'Organization Administrator',
                'password' => Hash::make($tempPassword),
                'status' => 'active',
                'must_change_password' => true,
                'email_verified_at' => now(),
            ]);

            return [$company, $orgAdmin];
        });

        $emailResult = TenantAccessService::sendMailSafe(
            $orgAdmin->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — Your {$company->organization_label} ID & Login Credentials",
                recipientName: $orgAdmin->name,
                heading: 'Welcome to PCS LearnSphere',
                lines: [
                    "Your organization {$company->company_name} ({$company->organization_label}) has been created and automatically activated on PCS LearnSphere.",
                    "Sign in using your Organization ID ({$company->organization_code}) and temporary password below (do NOT use email to sign in). You will be asked to update your password after first login.",
                ],
                actionLabel: 'Sign In with Organization ID',
                actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login',
                highlightBox: "Organization: {$company->organization_label}\nOrganization ID: {$company->organization_code}\nPortal User ID: {$orgAdmin->user_code}\nTemporary Password: {$tempPassword}"
            ),
            'organization_created',
            [
                'company_id' => $company->id,
                'recipient_user_id' => $orgAdmin->id,
                'related_type' => Company::class,
                'related_id' => $company->id,
            ]
        );

        AuditLogService::record(
            'organization.created',
            "Super Admin provisioned & activated {$company->organization_label}: {$company->company_name} ({$company->organization_code}).",
            $request->user()->id,
            $company->id,
            Company::class,
            $company->id,
            [
                'organization_number' => $company->organization_number,
                'organization_code' => $company->organization_code,
                'email_status' => $emailResult['status'],
            ],
            $request
        );

        $msg = $emailResult['sent']
            ? "{$company->organization_label} ({$company->company_name}) created, activated, and credentials emailed."
            : "{$company->organization_label} ({$company->company_name}) created and activated, but email delivery failed or was logged only: " . ($emailResult['message'] ?? 'Check Email Delivery Logs.');

        $freshCompany = $company->fresh();

        return response()->json([
            'message' => $msg,
            'email_delivery' => $emailResult,
            'organization' => $freshCompany,
            'company' => $freshCompany,
            'organization_admin' => $orgAdmin->load('role'),
        ], 201);
    }

    public function updateCompanyStatus(Request $request, Company $company): JsonResponse
    {
        if ($company->isOwner()) {
            return response()->json(['message' => 'Cannot alter PCS platform owner status.'], 422);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'suspended'])],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $oldStatus = $company->status;
        $company->update(['status' => $data['status']]);

        $orgAdmin = User::where('company_id', $company->id)
            ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
            ->first();

        if ($orgAdmin) {
            $msg = $data['status'] === 'active'
                ? 'Your organization account is active on PCS LearnSphere.'
                : 'Your organization access was suspended by PCS Super Admin.' . (! empty($data['notes']) ? " Note: {$data['notes']}" : '');

            TenantAccessService::notify(
                $orgAdmin->id,
                'Organization Status Updated',
                $msg,
                $data['status'] === 'active' ? 'success' : 'warning',
                '/organization/dashboard',
                $company->id,
                true
            );
        }

        AuditLogService::record(
            'organization.status_updated',
            "Organization {$company->company_name} status changed from {$oldStatus} to {$data['status']}.",
            $request->user()->id,
            $company->id,
            Company::class,
            $company->id,
            ['old_status' => $oldStatus, 'new_status' => $data['status']],
            $request
        );

        return response()->json([
            'message' => "Organization status updated to {$data['status']}.",
            'organization' => $company->fresh(),
            'company' => $company->fresh(),
        ]);
    }

    /**
     * List Organization Registration Applications (pending, active, rejected).
     */
    public function organizationApplications(Request $request): JsonResponse
    {
        $status = $request->string('status')->toString();

        $apps = Company::with(['reviewer:id,name,email'])
            ->where('company_type', 'organization')
            ->when($status, fn ($q) => $q->where('status', $status))
            ->orderByRaw("CASE WHEN status = 'pending' THEN 0 WHEN status = 'rejected' THEN 1 ELSE 2 END")
            ->latest()
            ->get()
            ->map(function (Company $c) {
                return [
                    ...$c->toArray(),
                    'has_proof_document' => (bool) $c->proof_document_path,
                    'proof_document_url' => $c->proof_document_path ? url("/api/super-admin/organization-applications/{$c->id}/proof") : null,
                ];
            });

        return response()->json(['applications' => $apps]);
    }

    public function viewOrganizationProof(Company $company): BinaryFileResponse|JsonResponse
    {
        if (! $company->proof_document_path || ! Storage::disk('local')->exists($company->proof_document_path)) {
            return response()->json(['message' => 'Organization proof document not found.'], 404);
        }

        return response()->file(Storage::disk('local')->path($company->proof_document_path), [
            'Content-Disposition' => 'inline; filename="' . ($company->proof_document_name ?: basename($company->proof_document_path)) . '"',
            'Cache-Control' => 'private, no-store, max-age=0',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function approveOrganizationApplication(Request $request, Company $company): JsonResponse
    {
        if ($company->isOwner()) {
            return response()->json(['message' => 'Cannot approve PCS owner organization.'], 422);
        }

        $admin = $request->user();
        $orgRole = Role::where('name', Role::ORGANIZATION)->firstOrFail();
        $tempPassword = CodeGeneratorService::properPassword($company->company_name);

        [$company, $orgAdmin] = DB::transaction(function () use ($company, $admin, $orgRole, $tempPassword) {
            if (! $company->organization_number) {
                $orgIdentity = CodeGeneratorService::allocateNextOrganizationIdentity();
                $orgNumber = $orgIdentity['organization_number'];
                $orgCode = $company->organization_code ?: $orgIdentity['organization_code'];
            } else {
                $orgNumber = $company->organization_number;
                $orgCode = $company->organization_code ?: ('ORG-' . str_pad((string) $orgNumber, 3, '0', STR_PAD_LEFT));
            }

            $company->update([
                'organization_number' => $orgNumber,
                'organization_code' => $orgCode,
                'vendor_code' => $company->vendor_code ?: $orgCode,
                'company_type' => 'organization',
                'status' => 'active',
                'subscription_status' => 'active',
                'rejection_reason' => null,
                'reviewed_by' => $admin->id,
                'reviewed_at' => now(),
            ]);

            $orgAdmin = User::where('company_id', $company->id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
                ->first();

            if (! $orgAdmin) {
                $orgAdmin = User::create([
                    'user_code' => CodeGeneratorService::userCode($orgCode, Role::ORGANIZATION),
                    'company_id' => $company->id,
                    'management_type' => 'organization',
                    'role_id' => $orgRole->id,
                    'name' => $company->contact_person ?: $company->company_name,
                    'email' => $company->company_email,
                    'phone' => $company->phone,
                    'job_title' => $company->designation ?: 'Organization Administrator',
                    'password' => Hash::make($tempPassword),
                    'status' => 'active',
                    'must_change_password' => true,
                    'email_verified_at' => now(),
                ]);
            } else {
                $orgAdmin->update([
                    'user_code' => $orgAdmin->user_code ?: CodeGeneratorService::userCode($orgCode, Role::ORGANIZATION),
                    'password' => Hash::make($tempPassword),
                    'status' => 'active',
                    'must_change_password' => true,
                ]);
            }

            return [$company->fresh(), $orgAdmin->fresh(['role', 'company'])];
        });

        $setupToken = Str::random(48);
        DB::table('password_reset_tokens')->updateOrInsert(
            ['email' => $orgAdmin->email],
            ['token' => Hash::make($setupToken), 'created_at' => now()]
        );

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $setupUrl = "{$frontendUrl}/forgot-password?email=" . urlencode($orgAdmin->email) . '&token=' . urlencode($setupToken);

        $emailResult = TenantAccessService::sendMailSafe(
            $orgAdmin->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — {$company->organization_label} Approved & Login Credentials",
                recipientName: $orgAdmin->name,
                heading: 'Your Organization Account is Approved & Active',
                lines: [
                    "Congratulations! Your organization application for {$company->company_name} ({$company->organization_label}) has been approved by PCS Super Admin.",
                    "Sign in using your Organization ID ({$company->organization_code}) and temporary password below, or set your permanent password using the secure setup link.",
                ],
                actionLabel: 'Set Password / Sign In',
                actionUrl: $setupUrl,
                highlightBox: "Organization: {$company->organization_label}\nOrganization ID: {$company->organization_code}\nPortal User ID: {$orgAdmin->user_code}\nTemporary Password: {$tempPassword}\nSetup Link: {$setupUrl}"
            ),
            'organization_approved',
            [
                'company_id' => $company->id,
                'recipient_user_id' => $orgAdmin->id,
                'related_type' => Company::class,
                'related_id' => $company->id,
            ]
        );

        AuditLogService::record(
            'organization.application_approved',
            "Super Admin approved {$company->organization_label}: {$company->company_name} ({$company->organization_code}).",
            $admin->id,
            $company->id,
            Company::class,
            $company->id,
            ['organization_number' => $company->organization_number, 'organization_code' => $company->organization_code, 'email_status' => $emailResult['status']],
            $request
        );

        $msg = $emailResult['sent']
            ? "Organization approved ({$company->organization_label} · {$company->organization_code}), and setup credentials emailed."
            : "Organization approved ({$company->organization_label} · {$company->organization_code}), but email delivery needs attention: " . ($emailResult['message'] ?? 'Check Email Logs.');

        return response()->json([
            'message' => $msg,
            'email_delivery' => $emailResult,
            'organization' => $company,
            'company' => $company,
            'organization_admin' => $orgAdmin,
        ]);
    }

    public function rejectOrganizationApplication(Request $request, Company $company): JsonResponse
    {
        if ($company->isOwner()) {
            return response()->json(['message' => 'Cannot reject PCS owner organization.'], 422);
        }

        $data = $request->validate([
            'rejection_reason' => ['required', 'string', 'max:1000'],
        ]);

        $admin = $request->user();
        $company->update([
            'status' => 'rejected',
            'subscription_status' => 'rejected',
            'rejection_reason' => trim($data['rejection_reason']),
            'reviewed_by' => $admin->id,
            'reviewed_at' => now(),
        ]);

        User::where('company_id', $company->id)->update(['status' => 'inactive']);

        $emailResult = TenantAccessService::sendMailSafe(
            $company->company_email,
            new PlatformNotificationMail(
                mailSubject: 'PCS LearnSphere — Organization Application Update',
                recipientName: $company->contact_person ?: $company->company_name,
                heading: 'Organization Registration Not Approved',
                lines: [
                    "Your organization registration application for {$company->company_name} was not approved at this time.",
                    "Reason: {$company->rejection_reason}",
                    'If you have updated documents or questions, please contact Pavitha Consultancy Services (PCS).',
                ],
                highlightBox: "Organization: {$company->company_name}\nStatus: Rejected\nReason: {$company->rejection_reason}"
            ),
            'organization_rejected',
            ['company_id' => $company->id, 'related_type' => Company::class, 'related_id' => $company->id]
        );

        AuditLogService::record(
            'organization.application_rejected',
            "Super Admin rejected organization application for {$company->company_name}.",
            $admin->id,
            $company->id,
            Company::class,
            $company->id,
            ['reason' => $company->rejection_reason],
            $request
        );

        return response()->json([
            'message' => 'Organization application rejected and applicant notified.',
            'email_delivery' => $emailResult,
            'organization' => $company->fresh(),
            'company' => $company->fresh(),
        ]);
    }

    public function institutions(): JsonResponse
    {
        $institutions = Institution::with([
            'company:id,organization_number,organization_code,vendor_code',
            'adminUser.company:id,organization_number,organization_code,vendor_code',
        ])
            ->withCount(['students', 'batches'])
            ->latest()
            ->get()
            ->map(function (Institution $inst) {
                $company = $inst->company ?? $inst->adminUser?->company;
                return [
                    ...$inst->toArray(),
                    'company_id' => $inst->company_id ?? $company?->id,
                    'user_code' => $inst->adminUser?->user_code,
                    'organization_number' => $company?->organization_number,
                    'organization_code' => $company?->organization_code ?? $company?->vendor_code,
                    'organization_label' => $company?->organization_label,
                    'logo_url' => $inst->logo_path ? url('/api/storage/' . ltrim($inst->logo_path, '/')) : null,
                    'has_id_proof' => (bool) $inst->id_proof_path,
                    'id_proof_url' => $inst->id_proof_path ? url("/api/super-admin/institutions/{$inst->id}/id-proof") : null,
                ];
            });

        return response()->json(['institutions' => $institutions]);
    }

    public function storeInstitution(Request $request): JsonResponse
    {
        $type = $request->input('institution_type');

        if ($type === 'institution') {
            $data = $request->validate([
                'institution_type' => ['required', Rule::in(['institution'])],
                'company_name' => ['required', 'string', 'max:255'],
                'contact_email' => ['required', 'email', 'max:255', 'unique:users,email', 'unique:companies,company_email'],
                'phone' => ['required', 'string', new IndianPhoneRule()],
                'registration_type' => ['nullable', Rule::in(['gst', 'pan', 'license'])],
                'gst_number' => ['nullable', 'string', 'max:50'],
                'pan_number' => ['nullable', 'string', 'max:50'],
                'license_number' => ['nullable', 'string', 'max:100'],
                'name' => ['required', 'string', 'max:255'],
                'logo_image' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp,svg', 'max:2048'],
            ], [
                'contact_email.unique' => 'This email address is already registered with another account.',
            ]);

            $registration = $this->resolveInstitutionRegistration($data);

            $logoPath = $request->hasFile('logo_image')
                ? $request->file('logo_image')->store('institution_logos', 'public')
                : null;

            $orgRole = Role::where('name', Role::ORGANIZATION)->firstOrFail();
            $plainPassword = CodeGeneratorService::properPassword($data['company_name']);
            $email = strtolower(trim($data['contact_email']));

            [$institution, $company, $adminUser] = DB::transaction(function () use ($data, $registration, $logoPath, $orgRole, $plainPassword, $email, $request) {
                $orgIdentity = CodeGeneratorService::allocateNextOrganizationIdentity();

                $company = Company::create([
                    'vendor_code' => $orgIdentity['organization_code'],
                    'organization_number' => $orgIdentity['organization_number'],
                    'organization_code' => $orgIdentity['organization_code'],
                    'company_name' => trim($data['company_name']),
                    'company_email' => $email,
                    'company_logo' => $logoPath,
                    'company_type' => 'organization',
                    'organization_type' => 'Institution',
                    'subscription_status' => 'active',
                    'status' => 'active',
                    'contact_person' => trim($data['name']),
                    'phone' => trim($data['phone']),
                    'gst_number' => $registration['gst_number'],
                    'registration_number' => $registration['pan_number'] ?? $registration['license_number'],
                    'brand_color' => '#2638A8',
                ]);

                $institution = Institution::create([
                    'company_id' => $company->id,
                    'institution_code' => CodeGeneratorService::institutionCode(),
                    'name' => trim($data['name']),
                    'company_name' => trim($data['company_name']),
                    'institution_type' => 'institution',
                    'contact_email' => $email,
                    'phone' => trim($data['phone']),
                    'registration_type' => $registration['registration_type'],
                    'gst_number' => $registration['gst_number'],
                    'pan_number' => $registration['pan_number'],
                    'license_number' => $registration['license_number'],
                    'logo_path' => $logoPath,
                    'status' => 'active',
                    'created_by' => $request->user()->id,
                ]);

                $adminUser = User::create([
                    'user_code' => CodeGeneratorService::institutionUserCode('institution'),
                    'company_id' => $company->id,
                    'management_type' => 'institution',
                    'institution_id' => $institution->id,
                    'role_id' => $orgRole->id,
                    'name' => trim($data['name']),
                    'email' => $email,
                    'phone' => trim($data['phone']),
                    'job_title' => 'Institution Administrator',
                    'password' => Hash::make($plainPassword),
                    'status' => 'active',
                    'must_change_password' => false,
                    'email_verified_at' => now(),
                ]);

                return [$institution, $company, $adminUser];
            });

            $loginUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login';
            $emailResult = TenantAccessService::sendMailSafe(
                $adminUser->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — {$company->organization_label} Login Credentials ({$adminUser->user_code})",
                    recipientName: $adminUser->name,
                    heading: 'Your Institution Organization Account is Ready',
                    lines: [
                        "Your institution {$institution->company_name} has been registered as {$company->organization_label} on PCS LearnSphere.",
                        "Use your User ID ({$adminUser->user_code}) or Organization ID ({$company->organization_code}) and Password below to sign in.",
                    ],
                    actionLabel: 'Sign In to PCS LearnSphere',
                    actionUrl: $loginUrl,
                    highlightBox: "Organization: {$company->organization_label}\nUser ID: {$adminUser->user_code}\nOrganization ID: {$company->organization_code}\nPassword: {$plainPassword}\nLogin URL: {$loginUrl}"
                ),
                'institution_created',
                [
                    'company_id' => $company->id,
                    'recipient_user_id' => $adminUser->id,
                    'related_type' => Institution::class,
                    'related_id' => $institution->id,
                ]
            );

            AuditLogService::record('institution.created', "Institution '{$institution->company_name}' ({$company->organization_label}, {$institution->institution_code}) created and credentials mailed to {$adminUser->email}.", $request->user()->id, $company->id, Institution::class, $institution->id, ['user_code' => $adminUser->user_code, 'organization_number' => $company->organization_number, 'email_status' => $emailResult['status']], $request);

            return response()->json([
                'message' => $emailResult['sent']
                    ? "Institution created as {$company->organization_label}. User ID ({$adminUser->user_code}) & Password emailed to {$adminUser->email}."
                    : "Institution created as {$company->organization_label} ({$adminUser->user_code}), but email delivery needs attention: " . ($emailResult['message'] ?? 'Check Email Logs.'),
                'email_delivery' => $emailResult,
                'organization' => $company,
                'institution' => [
                    ...$institution->toArray(),
                    'company_id' => $company->id,
                    'user_code' => $adminUser->user_code,
                    'organization_number' => $company->organization_number,
                    'organization_code' => $company->organization_code,
                    'organization_label' => $company->organization_label,
                    'logo_url' => $institution->logo_path ? url('/api/storage/' . ltrim($institution->logo_path, '/')) : null,
                    'has_id_proof' => false,
                    'id_proof_url' => null,
                ],
            ], 201);
        }

        if ($type === 'college_management') {
            $data = $request->validate([
                'institution_type' => ['required', Rule::in(['college_management'])],
                'contact_person' => ['required', 'string', 'max:255'],
                'contact_email' => ['required', 'email', 'max:255', 'unique:users,email', 'unique:companies,company_email'],
                'phone' => ['required', 'string', new IndianPhoneRule()],
                'college_name' => ['required', 'string', 'max:255'],
                'id_proof' => ['required', 'file', 'mimes:pdf,png,jpg,jpeg,doc,docx', 'max:10240'],
            ], [
                'contact_email.unique' => 'This email address is already registered with another account.',
                'id_proof.required' => 'Please upload the college work ID proof for the contact person.',
            ]);

            $proofFile = $request->file('id_proof');
            $proofPath = $proofFile->store('institution_id_proofs', 'local');
            $proofName = $proofFile->getClientOriginalName();

            $orgRole = Role::where('name', Role::ORGANIZATION)->firstOrFail();
            $plainPassword = CodeGeneratorService::properPassword($data['college_name']);
            $email = strtolower(trim($data['contact_email']));

            [$institution, $company, $adminUser] = DB::transaction(function () use ($data, $proofPath, $proofName, $orgRole, $plainPassword, $email, $request) {
                $orgIdentity = CodeGeneratorService::allocateNextOrganizationIdentity();

                $company = Company::create([
                    'vendor_code' => $orgIdentity['organization_code'],
                    'organization_number' => $orgIdentity['organization_number'],
                    'organization_code' => $orgIdentity['organization_code'],
                    'company_name' => trim($data['college_name']),
                    'company_email' => $email,
                    'company_type' => 'organization',
                    'organization_type' => 'College Management',
                    'subscription_status' => 'active',
                    'status' => 'active',
                    'contact_person' => trim($data['contact_person']),
                    'phone' => trim($data['phone']),
                    'proof_document_path' => $proofPath,
                    'proof_document_name' => $proofName,
                    'brand_color' => '#2638A8',
                ]);

                $institution = Institution::create([
                    'company_id' => $company->id,
                    'institution_code' => CodeGeneratorService::institutionCode(),
                    'name' => trim($data['college_name']),
                    'college_name' => trim($data['college_name']),
                    'institution_type' => 'college_management',
                    'contact_person' => trim($data['contact_person']),
                    'contact_email' => $email,
                    'phone' => trim($data['phone']),
                    'id_proof_path' => $proofPath,
                    'id_proof_name' => $proofName,
                    'status' => 'active',
                    'created_by' => $request->user()->id,
                ]);

                $adminUser = User::create([
                    'user_code' => CodeGeneratorService::institutionUserCode('college_management'),
                    'company_id' => $company->id,
                    'management_type' => 'institution',
                    'institution_id' => $institution->id,
                    'role_id' => $orgRole->id,
                    'name' => trim($data['contact_person']),
                    'email' => $email,
                    'phone' => trim($data['phone']),
                    'college_name' => trim($data['college_name']),
                    'job_title' => 'College Management Coordinator',
                    'password' => Hash::make($plainPassword),
                    'status' => 'active',
                    'must_change_password' => false,
                    'email_verified_at' => now(),
                ]);

                return [$institution, $company, $adminUser];
            });

            $loginUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login';
            $emailResult = TenantAccessService::sendMailSafe(
                $adminUser->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — {$company->organization_label} Login Credentials ({$adminUser->user_code})",
                    recipientName: $adminUser->name,
                    heading: 'Your College Management Organization Account is Ready',
                    lines: [
                        "Your college {$institution->college_name} has been registered as {$company->organization_label} on PCS LearnSphere.",
                        "Use your User ID ({$adminUser->user_code}) or Organization ID ({$company->organization_code}) and Password below to sign in.",
                    ],
                    actionLabel: 'Sign In to PCS LearnSphere',
                    actionUrl: $loginUrl,
                    highlightBox: "Organization: {$company->organization_label}\nUser ID: {$adminUser->user_code}\nOrganization ID: {$company->organization_code}\nPassword: {$plainPassword}\nLogin URL: {$loginUrl}"
                ),
                'college_management_created',
                [
                    'company_id' => $company->id,
                    'recipient_user_id' => $adminUser->id,
                    'related_type' => Institution::class,
                    'related_id' => $institution->id,
                ]
            );

            AuditLogService::record('institution.created', "College Management '{$institution->college_name}' ({$company->organization_label}, {$institution->institution_code}) created and credentials mailed to {$adminUser->email}.", $request->user()->id, $company->id, Institution::class, $institution->id, ['user_code' => $adminUser->user_code, 'organization_number' => $company->organization_number, 'email_status' => $emailResult['status']], $request);

            return response()->json([
                'message' => $emailResult['sent']
                    ? "College Management created as {$company->organization_label}. User ID ({$adminUser->user_code}) & Password emailed to {$adminUser->email}."
                    : "College Management created as {$company->organization_label} ({$adminUser->user_code}), but email delivery needs attention: " . ($emailResult['message'] ?? 'Check Email Logs.'),
                'email_delivery' => $emailResult,
                'organization' => $company,
                'institution' => [
                    ...$institution->toArray(),
                    'company_id' => $company->id,
                    'user_code' => $adminUser->user_code,
                    'organization_number' => $company->organization_number,
                    'organization_code' => $company->organization_code,
                    'organization_label' => $company->organization_label,
                    'logo_url' => null,
                    'has_id_proof' => true,
                    'id_proof_url' => url("/api/super-admin/institutions/{$institution->id}/id-proof"),
                ],
            ], 201);
        }

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'institution_type' => ['required', Rule::in(['college', 'internship', 'campus', 'program'])],
            'contact_person' => ['nullable', 'string', 'max:255'],
            'contact_email' => ['nullable', 'email', 'max:255'],
            'phone' => ['nullable', 'string', new IndianPhoneRule()],
            'city' => ['nullable', 'string', 'max:120'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $institution = Institution::create([
            'institution_code' => CodeGeneratorService::institutionCode(),
            'name' => $data['name'],
            'institution_type' => $data['institution_type'],
            'contact_person' => $data['contact_person'] ?? null,
            'contact_email' => $data['contact_email'] ?? null,
            'phone' => $data['phone'] ?? null,
            'city' => $data['city'] ?? null,
            'notes' => $data['notes'] ?? null,
            'status' => 'active',
            'created_by' => $request->user()->id,
        ]);

        AuditLogService::record('institution.created', "Institution/Program '{$institution->name}' ({$institution->institution_code}) created.", $request->user()->id, $request->user()->company_id, Institution::class, $institution->id, [], $request);

        return response()->json([
            'message' => 'Institution / internship group created.',
            'institution' => $institution,
        ], 201);
    }

    public function viewInstitutionIdProof(Institution $institution): BinaryFileResponse|JsonResponse
    {
        if (! $institution->id_proof_path || ! Storage::disk('local')->exists($institution->id_proof_path)) {
            return response()->json(['message' => 'College work ID proof not found.'], 404);
        }

        return response()->file(Storage::disk('local')->path($institution->id_proof_path), [
            'Content-Disposition' => 'inline; filename="' . ($institution->id_proof_name ?: basename($institution->id_proof_path)) . '"',
            'Cache-Control' => 'private, no-store, max-age=0',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function updateInstitution(Request $request, Institution $institution): JsonResponse
    {
        $adminUser = $institution->adminUser()->with('company')->first();
        $company = $adminUser?->company;

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:255'],
            'company_name' => ['nullable', 'string', 'max:255'],
            'college_name' => ['nullable', 'string', 'max:255'],
            'institution_type' => ['sometimes', Rule::in(['institution', 'college_management', 'college', 'internship', 'campus', 'program'])],
            'contact_person' => ['nullable', 'string', 'max:255'],
            'contact_email' => [
                'nullable',
                'email',
                'max:255',
                Rule::unique('users', 'email')->ignore($adminUser?->id),
                Rule::unique('companies', 'company_email')->ignore($company?->id),
            ],
            'phone' => ['nullable', 'string', new IndianPhoneRule()],
            'registration_type' => ['nullable', Rule::in(['gst', 'pan', 'license'])],
            'gst_number' => ['nullable', 'string', 'max:50'],
            'pan_number' => ['nullable', 'string', 'max:50'],
            'license_number' => ['nullable', 'string', 'max:100'],
            'city' => ['nullable', 'string', 'max:120'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
            'logo_image' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp,svg', 'max:2048'],
            'id_proof' => ['nullable', 'file', 'mimes:pdf,png,jpg,jpeg,doc,docx', 'max:10240'],
        ], [
            'contact_email.unique' => 'This email address is already registered with another account.',
        ]);

        if ($request->hasFile('logo_image')) {
            $data['logo_path'] = $request->file('logo_image')->store('institution_logos', 'public');
        }
        if ($request->hasFile('id_proof')) {
            $proofFile = $request->file('id_proof');
            $data['id_proof_path'] = $proofFile->store('institution_id_proofs', 'local');
            $data['id_proof_name'] = $proofFile->getClientOriginalName();
        }
        unset($data['logo_image'], $data['id_proof']);

        if (isset($data['contact_email'])) {
            $data['contact_email'] = strtolower(trim($data['contact_email']));
        }
        if (($institution->institution_type === 'college_management' || ($data['institution_type'] ?? null) === 'college_management') && ! empty($data['college_name']) && empty($data['name'])) {
            $data['name'] = trim($data['college_name']);
        }

        if ($institution->institution_type === 'institution' && (
            array_key_exists('registration_type', $data)
            || array_key_exists('gst_number', $data)
            || array_key_exists('pan_number', $data)
            || array_key_exists('license_number', $data)
        )) {
            $registration = $this->resolveInstitutionRegistration($data, $institution->registration_type);
            $data['registration_type'] = $registration['registration_type'];
            $data['gst_number'] = $registration['gst_number'];
            $data['pan_number'] = $registration['pan_number'];
            $data['license_number'] = $registration['license_number'];
        }

        DB::transaction(function () use ($institution, $adminUser, $company, $data) {
            $institution->update($data);

            if ($company) {
                $companyUpdates = [];
                if (array_key_exists('company_name', $data) && $data['company_name']) {
                    $companyUpdates['company_name'] = $data['company_name'];
                } elseif (array_key_exists('college_name', $data) && $data['college_name']) {
                    $companyUpdates['company_name'] = $data['college_name'];
                }
                if (! empty($data['contact_email'])) {
                    $companyUpdates['company_email'] = $data['contact_email'];
                }
                if (array_key_exists('contact_person', $data) && $data['contact_person']) {
                    $companyUpdates['contact_person'] = $data['contact_person'];
                } elseif (array_key_exists('name', $data) && $data['name'] && $institution->institution_type === 'institution') {
                    $companyUpdates['contact_person'] = $data['name'];
                }
                if (array_key_exists('phone', $data)) {
                    $companyUpdates['phone'] = $data['phone'];
                }
                if (array_key_exists('gst_number', $data)) {
                    $companyUpdates['gst_number'] = $data['gst_number'];
                }
                if (array_key_exists('pan_number', $data) || array_key_exists('license_number', $data)) {
                    $companyUpdates['registration_number'] = ($data['pan_number'] ?? null) ?? ($data['license_number'] ?? null);
                }
                if (array_key_exists('logo_path', $data)) {
                    $companyUpdates['company_logo'] = $data['logo_path'];
                }
                if (array_key_exists('id_proof_path', $data)) {
                    $companyUpdates['proof_document_path'] = $data['id_proof_path'];
                    $companyUpdates['proof_document_name'] = $data['id_proof_name'];
                }
                if (array_key_exists('status', $data)) {
                    $companyUpdates['status'] = $data['status'] === 'active' ? 'active' : 'suspended';
                }
                if ($companyUpdates !== []) {
                    $company->update($companyUpdates);
                }
            }

            if ($adminUser) {
                $userUpdates = [];
                if ($institution->institution_type === 'college_management') {
                    if (! empty($data['contact_person'])) {
                        $userUpdates['name'] = $data['contact_person'];
                    }
                    if (! empty($data['college_name'])) {
                        $userUpdates['college_name'] = $data['college_name'];
                    }
                } elseif (! empty($data['name'])) {
                    $userUpdates['name'] = $data['name'];
                }
                if (! empty($data['contact_email'])) {
                    $userUpdates['email'] = $data['contact_email'];
                }
                if (array_key_exists('phone', $data)) {
                    $userUpdates['phone'] = $data['phone'];
                }
                if (array_key_exists('status', $data)) {
                    $userUpdates['status'] = $data['status'];
                }
                if ($userUpdates !== []) {
                    $adminUser->update($userUpdates);
                }
            }
        });

        $fresh = $institution->fresh(['company:id,organization_number,organization_code,vendor_code', 'adminUser.company:id,organization_number,organization_code,vendor_code'])->loadCount(['students', 'batches']);
        $freshCompany = $fresh->company ?? $fresh->adminUser?->company;

        return response()->json([
            'message' => 'Institution updated.',
            'institution' => [
                ...$fresh->toArray(),
                'company_id' => $fresh->company_id ?? $freshCompany?->id,
                'user_code' => $fresh->adminUser?->user_code,
                'organization_number' => $freshCompany?->organization_number,
                'organization_code' => $freshCompany?->organization_code ?? $freshCompany?->vendor_code,
                'organization_label' => $freshCompany?->organization_label,
                'logo_url' => $fresh->logo_path ? url('/api/storage/' . ltrim($fresh->logo_path, '/')) : null,
                'has_id_proof' => (bool) $fresh->id_proof_path,
                'id_proof_url' => $fresh->id_proof_path ? url("/api/super-admin/institutions/{$fresh->id}/id-proof") : null,
            ],
        ]);
    }

    public function users(Request $request): JsonResponse
    {
        $viewer = $request->user()->load('role');
        $role = $request->string('role')->toString();
        $companyId = $request->integer('company_id') ?: null;
        $companyType = $request->string('company_type')->toString();
        $institutionId = $request->integer('institution_id') ?: null;
        $managementType = $request->string('management_type')->toString();
        $search = trim($request->string('search')->toString());
        $perPage = $request->integer('per_page') ?: null;

        $query = User::with([
            'role:id,name,display_name',
            'company:id,vendor_code,organization_number,organization_code,company_name,company_type,organization_type',
            'institution:id,institution_code,name,company_name,college_name,institution_type',
            'course:id,title,course_code',
            'taughtCourses:id,title,course_code',
            'trainerBatches:id,name,batch_code,course_id',
        ])
            ->withCount(['enrollments'])
            ->when($role, fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', $role)))
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when(in_array($companyType, ['owner', 'organization'], true), fn ($q) => $q->whereHas('company', fn ($c) => $c->where('company_type', $companyType)))
            ->when($institutionId, fn ($q) => $q->where('institution_id', $institutionId))
            ->when($managementType, fn ($q) => $q->where('management_type', $managementType))
            ->when($search !== '', fn ($q) => $q->where(function ($sub) use ($search) {
                $sub->where('name', 'like', "%{$search}%")
                    ->orWhere('user_code', 'like', "%{$search}%")
                    ->orWhere('college_name', 'like', "%{$search}%")
                    ->orWhere('degree', 'like', "%{$search}%")
                    ->orWhere('expertise', 'like', "%{$search}%")
                    ->orWhereHas('course', fn ($cr) => $cr->where('title', 'like', "%{$search}%")->orWhere('course_code', 'like', "%{$search}%"))
                    ->orWhereHas('company', fn ($c) => $c->where('company_name', 'like', "%{$search}%")
                        ->orWhere('organization_code', 'like', "%{$search}%"))
                    ->orWhere(function ($emailSub) use ($search) {
                        $emailSub->where('email', 'like', "%{$search}%")
                            ->whereHas('company', fn ($c) => $c->where('company_type', 'owner'));
                    });
            }))
            ->latest();

        if ($perPage !== null) {
            $perPage = max(1, min(100, $perPage));
            $paginator = $query->paginate($perPage);
            $items = collect($paginator->items())
                ->map(fn (User $u) => TenantAccessService::sanitizeStudentForViewer($u, $viewer))
                ->values();

            return response()->json([
                'users' => $items,
                'pagination' => [
                    'current_page' => $paginator->currentPage(),
                    'last_page' => $paginator->lastPage(),
                    'per_page' => $paginator->perPage(),
                    'total' => $paginator->total(),
                ],
            ]);
        }

        $users = $query->get()
            ->map(fn (User $u) => TenantAccessService::sanitizeStudentForViewer($u, $viewer));

        return response()->json(['users' => $users]);
    }

    public function storeUser(Request $request): JsonResponse
    {
        $isStudent = $request->input('role') === Role::STUDENT;
        $data = $request->validate([
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'management_type' => ['sometimes', Rule::in(['organization', 'super_admin_managed', 'institution'])],
            'institution_id' => ['nullable', 'integer', 'exists:institutions,id'],
            'role' => ['required', Rule::in([Role::TRAINER, Role::STUDENT, Role::ORGANIZATION])],
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            ...User::studentFieldValidationRules($isStudent, true),
            'job_title' => ['nullable', 'string', 'max:120'],
            'employment_type' => ['nullable', Rule::in(['full_time', 'part_time'])],
            ...$this->trainerDocumentValidationRules(),
            'expertise' => ['nullable', 'string', 'max:255'],
            'availability_notes' => ['nullable', 'string', 'max:500'],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
            'eligible_course_ids' => ['nullable', 'array'],
            'eligible_course_ids.*' => ['integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'password' => ['nullable', Password::min(8)],
        ], User::studentFieldValidationMessages());

        $documentAttrs = $this->extractUploadedTrainerDocuments($request);

        $managementType = $data['management_type']
            ?? (! empty($data['institution_id']) ? 'institution' : (! empty($data['company_id']) ? 'organization' : 'super_admin_managed'));

        $company = ! empty($data['company_id'])
            ? Company::findOrFail($data['company_id'])
            : Company::where('company_type', 'owner')->firstOrFail();

        if ($company->isOwner() && $managementType === 'organization') {
            $managementType = ! empty($data['institution_id']) ? 'institution' : 'super_admin_managed';
        }

        $role = Role::where('name', $data['role'])->firstOrFail();
        $plainPassword = ! empty($data['password']) ? $data['password'] : CodeGeneratorService::properPassword($data['name']);
        $prefix = $company->company_type === 'owner' ? 'PCS' : ($company->organization_code ?? $company->vendor_code ?? 'ORG');

        $isTrainerCreate = $data['role'] === Role::TRAINER;
        $requiresPasswordSetup = ! in_array($data['role'], [Role::TRAINER, Role::STUDENT], true);

        $user = DB::transaction(function () use ($data, $company, $managementType, $role, $plainPassword, $prefix, $documentAttrs, $isTrainerCreate, $requiresPasswordSetup, $request) {
            $user = User::create([
                'user_code' => CodeGeneratorService::userCode($prefix, $data['role']),
                'company_id' => $company->id,
                'management_type' => $managementType,
                'institution_id' => $data['institution_id'] ?? null,
                'role_id' => $role->id,
                'name' => $data['name'],
                'email' => strtolower(trim($data['email'])),
                'phone' => $data['phone'] ?? null,
                'college_name' => $data['college_name'] ?? null,
                'degree' => $data['degree'] ?? null,
                'purpose_of_joining' => $data['purpose_of_joining'] ?? null,
                'course_id' => $data['course_id'] ?? null,
                'job_title' => $data['job_title'] ?? null,
                'employment_type' => $data['employment_type'] ?? null,
                ...$documentAttrs,
                'expertise' => $data['expertise'] ?? null,
                'availability_notes' => $data['availability_notes'] ?? null,
                'password' => Hash::make($plainPassword),
                'status' => $isTrainerCreate ? 'pending' : ($data['status'] ?? 'active'),
                'trainer_allocated_at' => null,
                'must_change_password' => $requiresPasswordSetup,
                'email_verified_at' => now(),
            ]);

            if ($data['role'] === Role::TRAINER && ! empty($data['eligible_course_ids'])) {
                foreach ($data['eligible_course_ids'] as $cid) {
                    CourseTrainer::firstOrCreate(
                        ['course_id' => (int) $cid, 'trainer_id' => $user->id],
                        ['role_type' => 'co_trainer', 'assigned_by' => $request->user()->id]
                    );
                }
            }

            if ($data['role'] === Role::STUDENT && ! empty($data['batch_id'])) {
                $batch = Batch::findOrFail($data['batch_id']);
                Enrollment::updateOrCreate(
                    ['user_id' => $user->id, 'course_id' => $batch->course_id],
                    [
                        'company_id' => $company->id,
                        'batch_id' => $batch->id,
                        'status' => 'active',
                        'reviewed_by' => $request->user()->id,
                        'reviewed_at' => now(),
                        'enrolled_at' => now(),
                    ]
                );
                $batch->participatingCompanies()->syncWithoutDetaching([$company->id]);
            } elseif ($data['role'] === Role::STUDENT && ! empty($data['course_id'])) {
                Enrollment::firstOrCreate(
                    ['user_id' => $user->id, 'course_id' => (int) $data['course_id']],
                    [
                        'company_id' => $company->id,
                        'status' => 'pending',
                        'requested_at' => now(),
                    ]
                );
            }

            return $user;
        });

        if ($isTrainerCreate) {
            AuditLogService::record(
                'trainer.saved',
                "Super Admin saved trainer details {$user->user_code} (pending allocation).",
                $request->user()->id,
                $company->id,
                User::class,
                $user->id,
                ['role' => $role->name, 'management_type' => $managementType, 'email_status' => 'deferred'],
                $request
            );

            return response()->json([
                'message' => "Trainer details saved (ID: {$user->user_code}). Allocate as Trainer when ready to send credentials.",
                'email_delivery' => [
                    'sent' => false,
                    'status' => 'deferred',
                    'message' => 'Trainer email/notification will be sent after allocation.',
                ],
                'user' => TenantAccessService::sanitizeStudentForViewer($user->load(['role', 'company', 'institution:id,institution_code,name,company_name,college_name,institution_type', 'course:id,title,course_code', 'taughtCourses:id,title,course_code']), $request->user()),
            ], 201);
        }

        $idLabel = match ($data['role']) {
            Role::TRAINER => 'Trainer ID',
            Role::STUDENT => 'Student ID',
            default => 'Organization ID',
        };
        $eventType = match ($data['role']) {
            Role::TRAINER => 'trainer_created',
            Role::STUDENT => 'student_created',
            default => 'user_created',
        };

        $institution = $user->institution_id ? Institution::find($user->institution_id) : null;
        $orgLabel = $institution ? $institution->name : $company->company_name;

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        if ($requiresPasswordSetup) {
            $setupToken = Str::random(48);
            DB::table('password_reset_tokens')->updateOrInsert(
                ['email' => $user->email],
                ['token' => Hash::make($setupToken), 'created_at' => now()]
            );
            $actionUrl = "{$frontendUrl}/forgot-password?email=" . urlencode($user->email) . '&token=' . urlencode($setupToken);
            $actionLabel = 'Set Password / Sign In';
            $credentialLine = "Sign in using your {$idLabel} ({$user->user_code}) and temporary password below (or use the secure setup link). Do NOT use email as your login username.";
            $highlightBox = "{$idLabel}: {$user->user_code}\nProgram / Organization: {$orgLabel}\nTemporary Password: {$plainPassword}\nSetup Link: {$actionUrl}";
        } else {
            $actionUrl = "{$frontendUrl}/login";
            $actionLabel = 'Sign In to PCS LearnSphere';
            $credentialLine = "Sign in using your {$idLabel} ({$user->user_code}) and password below. Do NOT use email as your login username.";
            $highlightBox = "{$idLabel}: {$user->user_code}\nProgram / Organization: {$orgLabel}\nPassword: {$plainPassword}\nLogin URL: {$actionUrl}";
        }

        $emailResult = TenantAccessService::sendMailSafe(
            $user->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — Your {$idLabel} & Login Credentials",
                recipientName: $user->name,
                heading: 'Your PCS LearnSphere Account is Ready',
                lines: [
                    "An account has been created for you under {$orgLabel} with role: {$role->display_name}.",
                    $credentialLine,
                ],
                actionLabel: $actionLabel,
                actionUrl: $actionUrl,
                highlightBox: $highlightBox
            ),
            $eventType,
            [
                'company_id' => $company->id,
                'recipient_user_id' => $user->id,
                'related_type' => User::class,
                'related_id' => $user->id,
            ]
        );

        AuditLogService::record(
            'user.created',
            "Super Admin created {$role->name} user {$user->user_code} [{$managementType}].",
            $request->user()->id,
            $company->id,
            User::class,
            $user->id,
            ['role' => $role->name, 'management_type' => $managementType, 'email_status' => $emailResult['status']],
            $request
        );

        $msg = $emailResult['sent']
            ? ucfirst($data['role']) . " created (ID: {$user->user_code}) and credentials emailed."
            : ucfirst($data['role']) . " created (ID: {$user->user_code}), but email delivery needs attention: " . ($emailResult['message'] ?? 'Check Email Logs.');

        return response()->json([
            'message' => $msg,
            'email_delivery' => $emailResult,
            'user' => TenantAccessService::sanitizeStudentForViewer($user->load(['role', 'company', 'institution:id,institution_code,name,company_name,college_name,institution_type', 'course:id,title,course_code', 'taughtCourses:id,title,course_code']), $request->user()),
        ], 201);
    }

    public function bulkCreateInstitutionStudents(Request $request): JsonResponse
    {
        $admin = $request->user();
        $data = $request->validate([
            'institution_id' => ['nullable', 'integer', 'exists:institutions,id'],
            'institution_name' => ['nullable', 'string', 'max:255'],
            'institution_type' => ['nullable', Rule::in(['college', 'internship', 'campus', 'program'])],
            'students' => ['required', 'array', 'min:1', 'max:200'],
            'students.*.name' => ['required', 'string', 'max:255'],
            'students.*.email' => ['required', 'email', 'max:255'],
            'students.*.phone' => ['nullable', 'string', new IndianPhoneRule()],
            'course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'batch_name' => ['nullable', 'string', 'max:255'],
            'trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'class_days' => ['nullable', 'array'],
            'start_time' => ['nullable', 'string', 'max:10'],
            'end_time' => ['nullable', 'string', 'max:10'],
            'timezone' => ['nullable', 'string', 'max:64'],
            'platform' => ['nullable', Rule::in(['zoom', 'google_meet'])],
            'meeting_url' => ['nullable', 'url', 'max:500'],
        ]);

        $ownerCompany = Company::where('company_type', 'owner')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $trainer = null;
        $course = ! empty($data['course_id']) ? Course::with('trainers')->findOrFail($data['course_id']) : null;
        if (! empty($data['trainer_id'])) {
            $trainer = User::with('role')->findOrFail($data['trainer_id']);
            if ($trainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => 'Selected trainer must have Trainer role.'], 422);
            }
            if ($course) {
                $mappedIds = $course->trainers->pluck('id')->merge($course->instructor_id ? [$course->instructor_id] : [])->unique();
                if ($mappedIds->isNotEmpty() && ! $mappedIds->contains($trainer->id)) {
                    return response()->json(['message' => "Trainer {$trainer->name} is not qualified for '{$course->title}'."], 422);
                }
            }

            if (! empty($data['batch_id'])) {
                $existingBatch = Batch::findOrFail($data['batch_id']);
                if ($conflict = BatchScheduleConflictService::findTrainerConflict($trainer->id, $existingBatch, $existingBatch->id)) {
                    return response()->json([
                        'message' => BatchScheduleConflictService::formatTrainerConflictMessage($trainer, $conflict),
                    ], 422);
                }
            } elseif ($course && ! empty($data['batch_name'])) {
                $candidateSchedule = [
                    'status' => 'active',
                    'start_date' => $data['start_date'] ?? now()->toDateString(),
                    'end_date' => $data['end_date'] ?? null,
                    'class_days' => $data['class_days'] ?? [],
                    'start_time' => $data['start_time'] ?? null,
                    'end_time' => $data['end_time'] ?? null,
                    'timezone' => $data['timezone'] ?? 'Asia/Kolkata',
                ];
                if ($conflict = BatchScheduleConflictService::findTrainerConflict($trainer->id, $candidateSchedule)) {
                    return response()->json([
                        'message' => BatchScheduleConflictService::formatTrainerConflictMessage($trainer, $conflict),
                    ], 422);
                }
            }
        }

        $institution = ! empty($data['institution_id']) ? Institution::findOrFail($data['institution_id']) : null;
        if (! $institution && ! empty($data['institution_name'])) {
            $institution = Institution::create([
                'institution_code' => CodeGeneratorService::institutionCode(),
                'name' => $data['institution_name'],
                'institution_type' => $data['institution_type'] ?? 'internship',
                'status' => 'active',
                'created_by' => $admin->id,
            ]);
        }

        $createdStudents = [];
        $skipped = [];
        $emailStats = ['sent' => 0, 'failed' => 0];
        $batch = null;
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        DB::transaction(function () use ($data, $admin, $ownerCompany, $studentRole, $institution, $course, $trainer, &$batch, &$createdStudents, &$skipped) {
            if (! empty($data['batch_id'])) {
                $batch = Batch::findOrFail($data['batch_id']);
            } elseif ($course && ! empty($data['batch_name'])) {
                $timezone = $data['timezone'] ?? 'Asia/Kolkata';
                $daysText = ! empty($data['class_days']) ? implode(' / ', $data['class_days']) : 'Mon - Fri';
                $timeText = ! empty($data['start_time']) ? ($data['start_time'] . (! empty($data['end_time']) ? ' - ' . $data['end_time'] : '')) : '10:00';
                $batch = Batch::create([
                    'course_id' => $course->id,
                    'owner_company_id' => $ownerCompany->id,
                    'institution_id' => $institution?->id,
                    'batch_code' => CodeGeneratorService::batchCode(),
                    'name' => $data['batch_name'],
                    'batch_type' => 'institution',
                    'schedule_summary' => "{$daysText} · {$timeText} ({$timezone})",
                    'class_days' => $data['class_days'] ?? [],
                    'start_time' => $data['start_time'] ?? null,
                    'end_time' => $data['end_time'] ?? null,
                    'timezone' => $timezone,
                    'platform' => $data['platform'] ?? 'zoom',
                    'meeting_url' => $data['meeting_url'] ?? null,
                    'start_date' => $data['start_date'] ?? now()->toDateString(),
                    'end_date' => $data['end_date'] ?? null,
                    'max_capacity' => max(50, count($data['students'])),
                    'status' => 'active',
                ]);
                $batch->participatingCompanies()->sync([$ownerCompany->id]);
                if ($trainer) {
                    $batch->trainers()->syncWithoutDetaching([$trainer->id => ['is_primary' => true, 'assigned_by' => $admin->id]]);
                }
                CourseDiscussion::firstOrCreate(
                    ['course_id' => $course->id, 'batch_id' => $batch->id],
                    ['company_id' => $ownerCompany->id, 'title' => "{$course->title} · {$batch->name}", 'is_locked' => false]
                );
                if (! empty($data['meeting_url']) && $trainer) {
                    MeetingScheduleService::syncBatchSchedule($batch);
                }
            }

            foreach ($data['students'] as $row) {
                if (User::where('email', $row['email'])->exists()) {
                    $skipped[] = ['email' => $row['email'], 'reason' => 'Email already exists'];
                    continue;
                }
                $plainPassword = CodeGeneratorService::properPassword($row['name']);
                $student = User::create([
                    'user_code' => CodeGeneratorService::studentCode(),
                    'company_id' => $ownerCompany->id,
                    'management_type' => $institution ? 'institution' : 'super_admin_managed',
                    'institution_id' => $institution?->id,
                    'role_id' => $studentRole->id,
                    'name' => $row['name'],
                    'email' => $row['email'],
                    'phone' => $row['phone'] ?? null,
                    'job_title' => $institution ? ucfirst($institution->institution_type) . ' Student' : 'Direct Learner',
                    'password' => Hash::make($plainPassword),
                    'status' => 'active',
                    'must_change_password' => false,
                    'email_verified_at' => now(),
                ]);

                if ($batch) {
                    Enrollment::updateOrCreate(
                        ['user_id' => $student->id, 'course_id' => $batch->course_id],
                        [
                            'company_id' => $ownerCompany->id,
                            'batch_id' => $batch->id,
                            'status' => 'active',
                            'reviewed_by' => $admin->id,
                            'reviewed_at' => now(),
                            'enrolled_at' => now(),
                        ]
                    );
                }

                $createdStudents[] = ['user' => $student, 'plain_password' => $plainPassword];
            }
        });

        $orgLabel = $institution?->name ?? 'PCS Direct Learning Program';
        foreach ($createdStudents as $item) {
            $student = $item['user'];
            $mailRes = TenantAccessService::sendMailSafe(
                $student->email,
                new PlatformNotificationMail(
                    mailSubject: 'PCS LearnSphere — Your Student ID & Program Login',
                    recipientName: $student->name,
                    heading: 'Welcome to PCS LearnSphere',
                    lines: [
                        "Your Student account under {$orgLabel} is active." . ($batch ? " You are enrolled in Batch: {$batch->name} ({$batch->batch_code})." : ''),
                        "Sign in with your Student ID ({$student->user_code}) and password below.",
                    ],
                    actionLabel: 'Sign In with Student ID',
                    actionUrl: "{$frontendUrl}/login",
                    highlightBox: "Student ID: {$student->user_code}\nProgram: {$orgLabel}" . ($batch ? "\nBatch: {$batch->name}" : '') . "\nPassword: {$item['plain_password']}"
                ),
                'student_created',
                ['company_id' => $ownerCompany->id, 'recipient_user_id' => $student->id, 'related_type' => User::class, 'related_id' => $student->id]
            );
            $mailRes['sent'] ? $emailStats['sent']++ : $emailStats['failed']++;
        }

        if ($trainer && $batch && count($createdStudents) > 0) {
            TenantAccessService::notify(
                $trainer->id,
                'New Institution Batch Assigned',
                "You are assigned to {$batch->name} ({$orgLabel}) with " . count($createdStudents) . ' students.',
                'batch_trainer_assigned',
                "/trainer/batches/{$batch->id}",
                $trainer->company_id,
                true
            );
        }

        AuditLogService::record(
            'institution.students_created',
            'Super Admin created ' . count($createdStudents) . " direct/institution students ({$orgLabel}).",
            $admin->id,
            $ownerCompany->id,
            Institution::class,
            $institution?->id,
            ['batch_id' => $batch?->id, 'skipped' => count($skipped)],
            $request
        );

        return response()->json([
            'message' => count($createdStudents) . ' student(s) created' . ($batch ? " and added to batch {$batch->name}" : '') . '.',
            'institution' => $institution,
            'batch' => $batch,
            'created_count' => count($createdStudents),
            'students' => collect($createdStudents)->pluck('user')->values(),
            'skipped' => $skipped,
            'email_summary' => $emailStats,
        ], 201);
    }

    public function updateUser(Request $request, User $user): JsonResponse
    {
        $user->load(['role', 'company']);
        $isStudent = $user->role?->name === Role::STUDENT;
        $isOrgStudent = $isStudent && TenantAccessService::isOrganizationCompany($user->company, $user->company_id);

        $rules = [
            'name' => ['required', 'string', 'max:255'],
            'email' => [$isOrgStudent ? 'sometimes' : 'required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            'company_id' => ['sometimes', 'integer', 'exists:companies,id'],
            'management_type' => ['sometimes', Rule::in(['organization', 'super_admin_managed', 'institution'])],
            'institution_id' => ['nullable', 'integer', 'exists:institutions,id'],
            ...User::studentFieldValidationRules($isStudent && ! $isOrgStudent, false),
            'job_title' => ['nullable', 'string', 'max:120'],
            'employment_type' => ['nullable', Rule::in(['full_time', 'part_time'])],
            ...$this->trainerDocumentValidationRules(),
            'expertise' => ['nullable', 'string', 'max:255'],
            'availability_notes' => ['nullable', 'string', 'max:500'],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
            'eligible_course_ids' => ['nullable', 'array'],
            'eligible_course_ids.*' => ['integer', 'exists:courses,id'],
        ];
        if ($isOrgStudent) {
            $rules['college_name'] = ['required', 'string', 'max:255'];
            $rules['degree'] = ['required', 'string', 'max:120'];
            $rules['purpose_of_joining'] = ['required', Rule::in(User::PURPOSES_OF_JOINING)];
            $rules['phone'] = ['sometimes', 'nullable', 'string', new IndianPhoneRule()];
        }

        $data = $request->validate($rules, User::studentFieldValidationMessages());

        $documentAttrs = $this->extractUploadedTrainerDocuments($request, $user);

        $user->update([
            'name' => $data['name'],
            'email' => ! $isOrgStudent && array_key_exists('email', $data) ? strtolower(trim($data['email'])) : $user->email,
            'company_id' => $data['company_id'] ?? $user->company_id,
            'management_type' => $data['management_type'] ?? $user->management_type,
            'institution_id' => array_key_exists('institution_id', $data) ? $data['institution_id'] : $user->institution_id,
            'phone' => ! $isOrgStudent && array_key_exists('phone', $data) ? ($data['phone'] ?? $user->phone) : $user->phone,
            'college_name' => array_key_exists('college_name', $data) ? $data['college_name'] : $user->college_name,
            'degree' => array_key_exists('degree', $data) ? $data['degree'] : $user->degree,
            'purpose_of_joining' => array_key_exists('purpose_of_joining', $data) ? $data['purpose_of_joining'] : $user->purpose_of_joining,
            'course_id' => array_key_exists('course_id', $data) && $data['course_id'] ? (int) $data['course_id'] : $user->course_id,
            'job_title' => $data['job_title'] ?? $user->job_title,
            'employment_type' => array_key_exists('employment_type', $data) ? $data['employment_type'] : $user->employment_type,
            ...$documentAttrs,
            'expertise' => $data['expertise'] ?? $user->expertise,
            'availability_notes' => $data['availability_notes'] ?? $user->availability_notes,
            'status' => $data['status'] ?? $user->status,
        ]);

        if (($data['status'] ?? $user->status) !== 'active') {
            $user->tokens()->delete();
        }

        if ($user->role?->name === Role::TRAINER && array_key_exists('eligible_course_ids', $data)) {
            $syncData = [];
            foreach (($data['eligible_course_ids'] ?? []) as $cid) {
                $syncData[(int) $cid] = ['role_type' => 'co_trainer', 'assigned_by' => $request->user()->id];
            }
            $user->taughtCourses()->sync($syncData);
        }

        AuditLogService::record('user.updated', "Super Admin updated user {$user->user_code}.", $request->user()->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json([
            'message' => 'User details updated.',
            'user' => TenantAccessService::sanitizeStudentForViewer($user->fresh(['role', 'company', 'institution:id,institution_code,name,company_name,college_name,institution_type', 'course:id,title,course_code', 'taughtCourses:id,title,course_code']), $request->user()),
        ]);
    }

    public function viewUserResume(User $user): BinaryFileResponse|JsonResponse
    {
        return $this->viewUserDocument($user, 'resume');
    }

    public function viewUserDocument(User $user, string $documentType): BinaryFileResponse|JsonResponse
    {
        $meta = self::TRAINER_DOCUMENTS[$documentType] ?? null;
        if (! $meta) {
            return response()->json(['message' => 'Unknown document type.'], 404);
        }

        $path = $user->{$meta['path_col']};
        $name = $user->{$meta['name_col']};
        if (! $path || ! Storage::disk('local')->exists($path)) {
            return response()->json(['message' => "{$meta['label']} not found."], 404);
        }

        return response()->file(Storage::disk('local')->path($path), [
            'Content-Disposition' => 'inline; filename="' . ($name ?: basename($path)) . '"',
            'Cache-Control' => 'private, no-store, max-age=0',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function userDetails(Request $request, User $user): JsonResponse
    {
        $viewer = $request->user()->load('role');
        $user->load(['role', 'company', 'institution:id,institution_code,name,company_name,college_name,institution_type', 'course:id,title,course_code', 'taughtCourses:id,title,course_code,duration', 'trainerAvailabilities']);

        $roleName = $user->role?->name;
        if ($roleName === Role::TRAINER) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $courses = Course::whereIn('id', $courseIds)->withCount(['modules', 'lessons'])->get(['id', 'title', 'course_code', 'duration', 'status']);
            $batches = Batch::whereIn('id', $batchIds)->with('course:id,title')->withCount('enrollments')->get();
            $schedule = LiveClass::whereIn('batch_id', $batchIds)
                ->orWhere('trainer_id', $user->id)
                ->orWhere('replacement_trainer_id', $user->id)
                ->with(['course:id,title', 'batch:id,name,batch_code'])
                ->orderBy('scheduled_at')
                ->get();
            $leaves = TrainerLeave::where('trainer_id', $user->id)->latest()->get();
            $studentProgress = Enrollment::whereIn('batch_id', $batchIds)
                ->with(['user.company:id,company_type', 'user.role:id,name', 'course:id,title', 'batch:id,name'])
                ->get()
                ->map(function (Enrollment $en) use ($viewer) {
                    $arr = $en->toArray();
                    if ($en->user) {
                        $arr['user'] = TenantAccessService::sanitizeStudentForViewer($en->user, $viewer);
                    }
                    return $arr;
                });

            return response()->json([
                'user' => array_merge($user->toArray(), [
                    'has_resume' => (bool) $user->resume_path,
                    'has_aadhaar_card' => (bool) $user->aadhaar_card_path,
                    'has_pan_card' => (bool) $user->pan_card_path,
                    'has_course_certificate' => (bool) $user->course_certificate_path,
                    'is_trainer_allocated' => $user->isTrainerAllocated(),
                ]),
                'courses' => $courses,
                'batches' => $batches,
                'schedule' => $schedule,
                'leaves' => $leaves,
                'student_progress' => $studentProgress,
            ]);
        }

        $enrollments = Enrollment::with(['course:id,title,course_code,duration', 'batch:id,name,batch_code,start_date,schedule_summary'])
            ->where('user_id', $user->id)
            ->latest()
            ->get();
        $batchIds = $enrollments->pluck('batch_id')->filter()->unique();
        $schedule = LiveClass::whereIn('batch_id', $batchIds)
            ->with(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,name'])
            ->orderBy('scheduled_at')
            ->get();
        $attendance = Attendance::where('student_id', $user->id)->with('liveClass:id,title,scheduled_at')->latest()->get();
        $tasks = DailyTaskSubmission::where('student_id', $user->id)->with('task:id,title,max_marks,due_date,course_id')->latest()->get();
        $assignments = AssignmentSubmission::where('student_id', $user->id)->with('assignment:id,title,max_score,course_id')->latest()->get();
        $quizzes = QuizAttempt::where('student_id', $user->id)->with('quiz:id,title,course_id')->latest()->get();
        $certificates = Certificate::where('user_id', $user->id)->with('course:id,title')->latest()->get();
        $leaves = StudentLeave::where('student_id', $user->id)->with('batch:id,name')->latest()->get();

        return response()->json([
            'user' => TenantAccessService::sanitizeStudentForViewer($user, $viewer),
            'enrollments' => $enrollments,
            'batches' => Batch::whereIn('id', $batchIds)->with(['course:id,title', 'trainers:id,name,user_code'])->get(),
            'schedule' => $schedule,
            'attendance' => $attendance,
            'tasks' => $tasks,
            'assignments' => $assignments,
            'quizzes' => $quizzes,
            'certificates' => $certificates,
            'leaves' => $leaves,
        ]);
    }

    public function updateUserStatus(Request $request, User $user): JsonResponse
    {
        if ($user->id === $request->user()->id) {
            return response()->json(['message' => 'Cannot deactivate your own account.'], 422);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'inactive', 'pending'])],
        ]);

        $user->load('role');
        $oldStatus = $user->status;

        if ($user->role?->name === Role::TRAINER && $data['status'] === 'active' && ! $user->isTrainerAllocated()) {
            $allocation = TenantAccessService::allocateTrainerAccount($user, $request->user()->id);
            $emailResult = $allocation['email_delivery'];
            $allocatedUser = $allocation['user'];

            return response()->json([
                'message' => $emailResult['sent']
                    ? "Trainer allocated (ID: {$allocatedUser->user_code}) and credentials emailed."
                    : "Trainer allocated (ID: {$allocatedUser->user_code}), but email delivery needs attention: " . ($emailResult['message'] ?? 'Check Email Logs.'),
                'email_delivery' => $emailResult,
                'user' => TenantAccessService::sanitizeStudentForViewer($allocatedUser->load(['role', 'company', 'institution:id,institution_code,name,company_name,college_name,institution_type', 'course:id,title,course_code', 'taughtCourses:id,title,course_code']), $request->user()),
            ]);
        }

        $user->update(['status' => $data['status']]);
        if ($data['status'] !== 'active') {
            $user->tokens()->delete();
        }

        AuditLogService::record(
            'user.status_updated',
            "User {$user->email} status changed from {$oldStatus} to {$data['status']}.",
            $request->user()->id,
            $user->company_id,
            User::class,
            $user->id,
            [],
            $request
        );

        return response()->json(['message' => 'User status updated.', 'user' => $user->load(['role', 'company'])]);
    }

    public function allocateTrainer(Request $request, User $user): JsonResponse
    {
        $user->load(['role', 'company', 'institution']);
        if ($user->role?->name !== Role::TRAINER) {
            return response()->json(['message' => 'Selected user is not a Trainer.'], 422);
        }

        if ($user->isTrainerAllocated()) {
            return response()->json(['message' => 'This person is already allocated as a Trainer.'], 422);
        }

        $data = $request->validate([
            'eligible_course_ids' => ['nullable', 'array'],
            'eligible_course_ids.*' => ['integer', 'exists:courses,id'],
        ]);

        $allocation = TenantAccessService::allocateTrainerAccount(
            $user,
            $request->user()->id,
            array_key_exists('eligible_course_ids', $data) ? $data['eligible_course_ids'] : null
        );
        $emailResult = $allocation['email_delivery'];
        $allocatedUser = $allocation['user'];

        $msg = $emailResult['sent']
            ? "Trainer allocated (ID: {$allocatedUser->user_code}) and credentials emailed."
            : "Trainer allocated (ID: {$allocatedUser->user_code}), but email delivery needs attention: " . ($emailResult['message'] ?? 'Check Email Logs.');

        return response()->json([
            'message' => $msg,
            'email_delivery' => $emailResult,
            'user' => TenantAccessService::sanitizeStudentForViewer(
                $allocatedUser->load(['role', 'company', 'institution:id,institution_code,name,company_name,college_name,institution_type', 'course:id,title,course_code', 'taughtCourses:id,title,course_code']),
                $request->user()
            ),
        ]);
    }

    public function categories(): JsonResponse
    {
        $categories = CourseCategory::withCount('courses')
            ->with(['courses' => fn ($q) => $q->withCount('modules')])
            ->orderBy('name')
            ->get()
            ->map(function (CourseCategory $cat) {
                $modulesCount = $cat->courses->sum('modules_count');
                $arr = $cat->toArray();
                unset($arr['courses']);
                $arr['modules_count'] = (int) $modulesCount;
                return $arr;
            });

        return response()->json([
            'categories' => $categories,
        ]);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string'],
            'icon' => ['nullable', 'string', 'max:50'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $category = CourseCategory::create([
            'company_id' => $request->user()->company_id,
            'name' => $data['name'],
            'slug' => Str::slug($data['name']) . '-' . Str::random(3),
            'description' => $data['description'] ?? null,
            'icon' => $data['icon'] ?? 'BookOpen',
            'is_active' => $data['is_active'] ?? true,
        ]);

        return response()->json(['message' => 'Category created.', 'category' => $category], 201);
    }

    public function deleteCategory(CourseCategory $category): JsonResponse
    {
        if ($category->courses()->exists()) {
            return response()->json(['message' => 'Cannot delete category with existing courses.'], 422);
        }
        $category->delete();

        return response()->json(['message' => 'Category deleted.']);
    }

    public function reports(Request $request): JsonResponse
    {
        $companies = Company::withCount([
            'users as students_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::STUDENT)),
            'users as trainers_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::TRAINER)),
            'courses',
            'enrollments',
            'batches',
        ])->get();

        $institutions = Institution::withCount(['students', 'batches'])->latest()->get();

        $enrollmentReport = Enrollment::with(['user.company:id,company_type', 'user.role:id,name', 'company:id,company_name,company_type', 'course:id,title', 'batch:id,name,batch_code'])
            ->latest()
            ->take(100)
            ->get()
            ->map(function (Enrollment $en) use ($request) {
                $arr = $en->toArray();
                if ($en->user) {
                    $arr['user'] = TenantAccessService::sanitizeStudentForViewer($en->user, $request->user());
                }
                return $arr;
            });

        $batchReport = Batch::with(['course:id,title', 'ownerCompany:id,company_name', 'institution:id,name', 'trainers:id,user_code,name'])
            ->withCount(['enrollments', 'liveClasses'])
            ->latest()
            ->get();

        $allAttendanceSummary = AttendanceReportService::summarizeCollection(
            Attendance::select('id', 'student_id', 'status')->get()
        );
        $emailStats = EmailLog::selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status');

        $taskStats = [
            'total_tasks' => \App\Models\DailyTask::count(),
            'submitted' => DailyTaskSubmission::whereIn('status', ['submitted', 'late'])->count(),
            'completed' => DailyTaskSubmission::whereIn('status', ['completed', 'graded', 'reviewed'])->count(),
            'graded_count' => DailyTaskSubmission::whereNotNull('marks')->count(),
            'avg_marks' => round((float) (DailyTaskSubmission::whereNotNull('marks')->avg('marks') ?? 0), 1),
        ];

        $leaveReport = [
            'student_leaves' => StudentLeave::with(['student:id,user_code,name', 'batch:id,name'])->latest()->take(50)->get(),
            'trainer_leaves' => TrainerLeave::with(['trainer:id,user_code,name', 'company:id,company_name'])->latest()->take(50)->get(),
        ];

        $replacements = \App\Models\TrainerReplacement::with(['batch:id,name', 'course:id,title', 'originalTrainer:id,user_code,name', 'replacementTrainer:id,user_code,name'])
            ->latest()
            ->take(50)
            ->get();

        $certificates = Certificate::with(['user:id,user_code,name', 'course:id,title', 'company:id,company_name'])
            ->latest('issued_at')
            ->take(50)
            ->get();

        $feedback = CourseFeedback::with(['course:id,title', 'trainer:id,name', 'student:id,user_code,name'])
            ->whereNotNull('submitted_at')
            ->latest()
            ->take(50)
            ->get();

        $filterOptions = [
            'companies' => Company::orderBy('company_name')->get(['id', 'company_name', 'company_type']),
            'institutions' => Institution::orderBy('name')->get(['id', 'name', 'institution_code', 'institution_type']),
            'courses' => Course::orderBy('title')->get(['id', 'title', 'course_code']),
            'batches' => Batch::orderBy('name')->get(['id', 'name', 'batch_code', 'course_id', 'owner_company_id', 'institution_id', 'status']),
        ];

        return response()->json([
            'company_breakdown' => $companies,
            'institutions_breakdown' => $institutions,
            'enrollment_report' => $enrollmentReport,
            'batch_report' => $batchReport,
            'attendance_breakdown' => $allAttendanceSummary,
            'filter_options' => $filterOptions,
            'task_stats' => $taskStats,
            'leave_report' => $leaveReport,
            'replacement_report' => $replacements,
            'certificates_report' => $certificates,
            'feedback_report' => $feedback,
            'email_delivery_stats' => $emailStats,
            'trainer_sharing_count' => TrainerAssignment::count(),
            'certificates_issued' => Certificate::where('status', 'valid')->count(),
            'active_batches' => Batch::where('status', 'active')->count(),
            'total_batches' => Batch::count(),
            'total_enrollments' => Enrollment::count(),
            'total_students' => User::whereHas('role', fn ($r) => $r->where('name', Role::STUDENT))->count(),
        ]);
    }

    public function attendanceReport(Request $request): JsonResponse
    {
        $filters = $request->only([
            'date_from',
            'date_to',
            'company_id',
            'institution_id',
            'batch_id',
            'course_id',
            'status',
            'search',
        ]);

        $perPage = min(100, max(5, (int) $request->integer('per_page', 25)));

        $baseQuery = AttendanceReportService::buildFilteredAttendanceQuery($filters);

        $summaryRecords = (clone $baseQuery)->select('id', 'student_id', 'status')->get();
        $summary = AttendanceReportService::summarizeCollection($summaryRecords);

        $paginator = (clone $baseQuery)
            ->orderByDesc('attendance_date')
            ->orderByDesc('id')
            ->paginate($perPage);

        $rows = AttendanceReportService::formatRecords(collect($paginator->items()), $request->user());

        return response()->json([
            'records' => $rows,
            'summary' => $summary,
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ]);
    }

    public function studentAttendanceHistory(Request $request, User $student): JsonResponse
    {
        $filters = $request->only(['date_from', 'date_to', 'batch_id', 'course_id']);
        $history = AttendanceReportService::buildStudentHistory($student, $filters, $request->user());

        return response()->json($history);
    }

    public function batchAttendanceMatrix(Request $request, Batch $batch): JsonResponse
    {
        $filters = $request->only(['date_from', 'date_to', 'company_id', 'institution_id', 'search']);
        $matrix = AttendanceReportService::buildBatchMatrix($batch, $filters, $request->user());

        return response()->json($matrix);
    }

    public function exportReportCsv(Request $request): StreamedResponse
    {
        $report = strtolower(trim((string) $request->query('report', 'companies')));
        $filters = $request->only([
            'date_from',
            'date_to',
            'company_id',
            'institution_id',
            'batch_id',
            'course_id',
            'status',
            'search',
        ]);

        if (in_array($report, ['attendance', 'attendance_tasks'], true)) {
            $records = AttendanceReportService::buildFilteredAttendanceQuery($filters)
                ->orderByDesc('attendance_date')
                ->orderByDesc('id')
                ->get();
            $rows = AttendanceReportService::formatRecords($records, $request->user());

            return response()->streamDownload(function () use ($rows) {
                $out = fopen('php://output', 'w');
                fputcsv($out, [
                    'Student Name',
                    'Student ID',
                    'Organization / Institution',
                    'Batch',
                    'Course',
                    'Class Date',
                    'Class Topic / Day',
                    'Attendance Status',
                    'Recorded Time',
                    'Source',
                ]);
                foreach ($rows as $row) {
                    fputcsv($out, [
                        $row['student_name'],
                        $row['student_code'],
                        $row['organization_display'],
                        $row['batch_name'] . ($row['batch_code'] ? " ({$row['batch_code']})" : ''),
                        $row['course_title'],
                        $row['class_date'] ?? '—',
                        $row['class_topic'],
                        $row['status_label'],
                        $row['recorded_at'] ? Carbon::parse($row['recorded_at'])->timezone('Asia/Kolkata')->format('Y-m-d h:i A') : '—',
                        $row['recorded_source'] === 'joined' ? 'Student Join' : 'Trainer Marked',
                    ]);
                }
                fclose($out);
            }, 'pcs-learnsphere-attendance-report.csv', ['Content-Type' => 'text/csv']);
        }

        if ($report === 'enrollments') {
            $companyFilter = ! empty($filters['company_id']) ? (int) $filters['company_id'] : null;
            $statusFilter = trim((string) ($filters['status'] ?? ''));
            $search = trim((string) ($filters['search'] ?? ''));
            $enrollments = Enrollment::with(['user.company:id,company_type', 'user.role:id,name', 'company:id,company_name,company_type', 'course:id,title', 'batch:id,name,batch_code'])
                ->when($companyFilter, fn ($q) => $q->where('company_id', $companyFilter))
                ->when($statusFilter !== '', fn ($q) => $q->where('status', $statusFilter))
                ->when($search !== '', function ($q) use ($search) {
                    $like = '%' . $search . '%';
                    $q->where(function ($sub) use ($like) {
                        $sub->whereHas('user', fn ($u) => $u->where('name', 'like', $like)->orWhere('user_code', 'like', $like))
                            ->orWhereHas('company', fn ($c) => $c->where('company_name', 'like', $like))
                            ->orWhereHas('course', fn ($c) => $c->where('title', 'like', $like))
                            ->orWhereHas('batch', fn ($b) => $b->where('name', 'like', $like));
                    });
                })
                ->latest()
                ->get();

            return response()->streamDownload(function () use ($enrollments, $request) {
                $out = fopen('php://output', 'w');
                fputcsv($out, ['Student Name', 'Student ID', 'Organization', 'Course', 'Batch', 'Progress (%)', 'Status']);
                foreach ($enrollments as $en) {
                    $safeUser = $en->user ? TenantAccessService::sanitizeStudentForViewer($en->user, $request->user()) : null;
                    fputcsv($out, [
                        $safeUser['name'] ?? ($en->user?->name ?? '—'),
                        $safeUser['user_code'] ?? ($en->user?->user_code ?? '—'),
                        $en->company?->company_name ?? '—',
                        $en->course?->title ?? '—',
                        $en->batch?->name ?? 'Unassigned',
                        $en->progress_percent ?? 0,
                        $en->status,
                    ]);
                }
                fclose($out);
            }, 'pcs-learnsphere-batch-seats-report.csv', ['Content-Type' => 'text/csv']);
        }

        if ($report === 'batches') {
            $statusFilter = trim((string) ($filters['status'] ?? ''));
            $search = trim((string) ($filters['search'] ?? ''));
            $batches = Batch::with(['course:id,title', 'ownerCompany:id,company_name', 'trainers:id,user_code,name'])
                ->withCount(['enrollments', 'liveClasses'])
                ->when($statusFilter !== '', fn ($q) => $q->where('status', $statusFilter))
                ->when($search !== '', function ($q) use ($search) {
                    $like = '%' . $search . '%';
                    $q->where(function ($sub) use ($like) {
                        $sub->where('name', 'like', $like)
                            ->orWhere('batch_code', 'like', $like)
                            ->orWhereHas('course', fn ($c) => $c->where('title', 'like', $like));
                    });
                })
                ->latest()
                ->get();

            return response()->streamDownload(function () use ($batches) {
                $out = fopen('php://output', 'w');
                fputcsv($out, ['Batch Name', 'Batch Code', 'Course', 'Organization', 'Trainers', 'Enrolled Students', 'Total Sessions', 'Status']);
                foreach ($batches as $b) {
                    fputcsv($out, [
                        $b->name,
                        $b->batch_code,
                        $b->course?->title ?? '—',
                        $b->ownerCompany?->company_name ?? '—',
                        $b->trainers->pluck('name')->implode(', ') ?: 'Unassigned',
                        $b->enrollments_count,
                        $b->live_classes_count,
                        $b->status,
                    ]);
                }
                fclose($out);
            }, 'pcs-learnsphere-batches-report.csv', ['Content-Type' => 'text/csv']);
        }

        if ($report === 'leaves_replacements') {
            $statusFilter = trim((string) ($filters['status'] ?? ''));
            $studentLeaves = StudentLeave::with(['student:id,user_code,name', 'batch:id,name'])
                ->when($statusFilter !== '', fn ($q) => $q->where('status', $statusFilter))
                ->latest()
                ->get();
            $trainerLeaves = TrainerLeave::with(['trainer:id,user_code,name', 'company:id,company_name'])
                ->when($statusFilter !== '', fn ($q) => $q->where('status', $statusFilter))
                ->latest()
                ->get();

            return response()->streamDownload(function () use ($studentLeaves, $trainerLeaves) {
                $out = fopen('php://output', 'w');
                fputcsv($out, ['Type', 'Name', 'ID', 'Batch / Organization', 'From Date', 'To Date', 'Status']);
                foreach ($studentLeaves as $l) {
                    fputcsv($out, ['Student Leave', $l->student?->name ?? '—', $l->student?->user_code ?? '—', $l->batch?->name ?? '—', $l->from_date?->toDateString() ?? '—', $l->to_date?->toDateString() ?? '—', $l->status]);
                }
                foreach ($trainerLeaves as $l) {
                    fputcsv($out, ['Trainer Leave', $l->trainer?->name ?? '—', $l->trainer?->user_code ?? '—', $l->company?->company_name ?? '—', $l->from_date?->toDateString() ?? '—', $l->to_date?->toDateString() ?? '—', $l->status]);
                }
                fclose($out);
            }, 'pcs-learnsphere-leaves-report.csv', ['Content-Type' => 'text/csv']);
        }

        if ($report === 'certificates_feedback') {
            $statusFilter = trim((string) ($filters['status'] ?? ''));
            $certs = Certificate::with(['user:id,user_code,name', 'course:id,title', 'company:id,company_name'])
                ->when($statusFilter !== '', fn ($q) => $q->where('status', $statusFilter))
                ->latest('issued_at')
                ->get();

            return response()->streamDownload(function () use ($certs) {
                $out = fopen('php://output', 'w');
                fputcsv($out, ['Certificate Number', 'Recipient Name', 'Student ID', 'Course', 'Organization', 'Issued Date', 'Status']);
                foreach ($certs as $c) {
                    fputcsv($out, [
                        $c->certificate_number,
                        $c->recipient_name ?: ($c->user?->name ?? '—'),
                        $c->user?->user_code ?? '—',
                        $c->course_name ?: ($c->course?->title ?? '—'),
                        $c->company?->company_name ?? '—',
                        $c->issued_at?->toDateString() ?? '—',
                        $c->status,
                    ]);
                }
                fclose($out);
            }, 'pcs-learnsphere-certificates-report.csv', ['Content-Type' => 'text/csv']);
        }

        $companyFilter = ! empty($filters['company_id']) ? (int) $filters['company_id'] : null;
        $search = trim((string) ($filters['search'] ?? ''));
        $companies = Company::withCount([
            'users as students_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::STUDENT)),
            'users as trainers_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::TRAINER)),
            'courses',
            'enrollments',
            'batches',
        ])
            ->when($companyFilter, fn ($q) => $q->where('id', $companyFilter))
            ->when($search !== '', fn ($q) => $q->where('company_name', 'like', '%' . $search . '%'))
            ->get();

        return response()->streamDownload(function () use ($companies) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Organization ID', 'Organization Name', 'Type', 'Status', 'Students', 'Trainers', 'Batches', 'Courses', 'Enrollments']);
            foreach ($companies as $c) {
                fputcsv($out, [
                    $c->organization_code ?? $c->vendor_code ?? ('ORG-' . $c->id),
                    $c->company_name,
                    $c->company_type,
                    $c->status,
                    $c->students_count,
                    $c->trainers_count,
                    $c->batches_count,
                    $c->courses_count,
                    $c->enrollments_count,
                ]);
            }
            fclose($out);
        }, 'pcs-learnsphere-platform-report.csv', ['Content-Type' => 'text/csv']);
    }

    public function courseMonitor(Request $request, Course $course): JsonResponse
    {
        $viewer = $request->user()->load('role');
        $course->load([
            'company:id,company_name',
            'category:id,name',
            'instructor:id,name,email,user_code',
            'trainers:id,name,email,user_code,expertise,company_id',
            'modules.lessons',
            'batches.trainers:id,name,email',
            'batches.participatingCompanies:id,company_name',
        ]);

        $rawEnrollments = Enrollment::with(['user.company:id,company_type', 'user.role:id,name', 'company:id,company_name,company_type', 'batch:id,name,batch_code'])
            ->where('course_id', $course->id)
            ->latest()
            ->get();

        $enrollments = $rawEnrollments->map(function (Enrollment $en) use ($viewer) {
            $arr = $en->toArray();
            if ($en->user) {
                $arr['user'] = TenantAccessService::sanitizeStudentForViewer($en->user, $viewer);
            }
            return $arr;
        });

        $companyCounts = $rawEnrollments->groupBy('company_id')->map(function ($group) {
            $first = $group->first();
            return [
                'company_id' => $first->company_id,
                'company_name' => $first->company?->company_name ?? 'Unknown',
                'total_students' => $group->count(),
                'completed_students' => $group->where('status', 'completed')->count(),
                'avg_progress' => (int) round($group->avg('progress_percent') ?? 0),
            ];
        })->values();

        $assignments = Assignment::withCount('submissions')->where('course_id', $course->id)->get();
        $quizzes = Quiz::withCount('attempts')->where('course_id', $course->id)->get();
        $attendanceSummary = Attendance::where('course_id', $course->id)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');
        $certificates = Certificate::with('user:id,name,user_code')
            ->where('course_id', $course->id)
            ->latest('issued_at')
            ->get();

        return response()->json([
            'course' => $course,
            'enrollments' => $enrollments,
            'company_breakdown' => $companyCounts,
            'assignments' => $assignments,
            'quizzes' => $quizzes,
            'attendance_summary' => $attendanceSummary,
            'certificates' => $certificates,
            'summary' => [
                'total_enrolled' => $rawEnrollments->count(),
                'avg_progress' => (int) round($rawEnrollments->avg('progress_percent') ?? 0),
                'completed_count' => $rawEnrollments->where('status', 'completed')->count(),
                'certificates_count' => $certificates->count(),
                'assignment_submissions' => AssignmentSubmission::whereIn('assignment_id', $assignments->pluck('id'))->count(),
                'quiz_attempts' => QuizAttempt::whereIn('quiz_id', $quizzes->pluck('id'))->count(),
            ],
        ]);
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $companyId = $request->integer('company_id') ?: null;
        $action = $request->string('action')->toString();

        $logs = AuditLog::with(['user:id,name,email,user_code', 'company:id,company_name'])
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($action, fn ($q) => $q->where('action', 'like', "%{$action}%"))
            ->latest('created_at')
            ->take(100)
            ->get();

        return response()->json(['audit_logs' => $logs]);
    }

    public function settings(): JsonResponse
    {
        return response()->json([
            'settings' => PlatformSetting::orderBy('group')->orderBy('key')->get(),
            'mail_diagnostics' => EmailDeliveryService::diagnostics(),
        ]);
    }

    public function emailLogs(Request $request): JsonResponse
    {
        $status = $request->string('status')->toString();
        $companyId = $request->integer('company_id') ?: null;
        $eventType = $request->string('event_type')->toString();

        $logs = EmailLog::with(['company:id,company_name,organization_number,organization_code,vendor_code,company_type', 'recipient:id,user_code,name,email,role_id,company_id', 'recipient.role:id,name'])
            ->when($status, fn ($q) => $q->where('status', $status))
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($eventType, fn ($q) => $q->where('event_type', $eventType))
            ->latest()
            ->take(150)
            ->get()
            ->map(function (EmailLog $log) {
                $arr = $log->toArray();
                $isOrganizationStudent = $log->recipient
                    && $log->recipient->role?->name === Role::STUDENT
                    && $log->company?->company_type === 'organization';
                if ($isOrganizationStudent) {
                    $arr['recipient_email'] = '***@organization-protected';
                    if (isset($arr['recipient']['email'])) {
                        unset($arr['recipient']['email']);
                    }
                }
                return $arr;
            });

        return response()->json([
            'email_logs' => $logs,
            'diagnostics' => EmailDeliveryService::diagnostics(),
        ]);
    }

    public function resendEmailLog(Request $request, EmailLog $emailLog): JsonResponse
    {
        $result = EmailDeliveryService::resend($emailLog, $request->user());

        return response()->json([
            'message' => $result['sent']
                ? 'Email resent successfully.'
                : 'Email resend did not complete via SMTP: ' . ($result['message'] ?? 'Check diagnostics.'),
            'email_delivery' => $result,
            'email_log' => $result['email_log'],
        ], $result['sent'] ? 200 : 422);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'settings' => ['required', 'array'],
            'settings.*.key' => ['required', 'string'],
            'settings.*.value' => ['nullable', 'string'],
        ]);

        foreach ($data['settings'] as $item) {
            PlatformSetting::updateOrCreate(
                ['key' => $item['key']],
                ['value' => $item['value'] ?? '']
            );
        }

        AuditLogService::record('settings.updated', 'Platform settings updated by Super Admin.', $request->user()->id, $request->user()->company_id, null, null, [], $request);

        return response()->json([
            'message' => 'Platform settings saved.',
            'settings' => PlatformSetting::orderBy('group')->orderBy('key')->get(),
        ]);
    }

    /**
     * Validate and normalize an institution's registration identifier (GST, PAN, or License).
     */
    private function resolveInstitutionRegistration(array $data, ?string $fallbackType = null): array
    {
        $fields = [
            'gst' => ['column' => 'gst_number', 'label' => 'GST Number'],
            'pan' => ['column' => 'pan_number', 'label' => 'PAN Number'],
            'license' => ['column' => 'license_number', 'label' => 'License Number'],
        ];

        $regType = $data['registration_type'] ?? null;
        if (! $regType) {
            foreach ($fields as $type => $meta) {
                if (! empty(trim((string) ($data[$meta['column']] ?? '')))) {
                    $regType = $type;
                    break;
                }
            }
            $regType = $regType ?: ($fallbackType ?: 'gst');
        }

        $activeMeta = $fields[$regType];
        $activeValue = strtoupper(trim((string) ($data[$activeMeta['column']] ?? '')));
        if ($activeValue === '') {
            throw ValidationException::withMessages([
                $activeMeta['column'] => ["{$activeMeta['label']} is required."],
            ]);
        }

        return [
            'registration_type' => $regType,
            'gst_number' => $regType === 'gst' ? $activeValue : null,
            'pan_number' => $regType === 'pan' ? $activeValue : null,
            'license_number' => $regType === 'license' ? $activeValue : null,
        ];
    }
}
