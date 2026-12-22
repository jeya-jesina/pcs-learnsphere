<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Certificate;
use App\Models\Course;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CertificateService;
use App\Services\CodeGeneratorService;
use App\Services\EmailDeliveryService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

class SuperAdminCertificateController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $search = trim($request->string('search')->toString());
        $purpose = trim($request->string('purpose')->toString());
        $source = trim($request->string('source')->toString());
        $deliveryStatus = trim($request->string('delivery_status')->toString());
        $status = trim($request->string('status')->toString());
        $bulkBatchId = trim($request->string('bulk_batch_id')->toString());

        $query = Certificate::with([
            'user:id,user_code,name,email,purpose_of_joining,company_id',
            'course:id,title,category_id,course_code,duration',
            'course.category:id,name',
            'company:id,company_name',
            'batch:id,name,batch_code',
            'sender:id,name',
        ]);

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('certificate_number', 'like', "%{$search}%")
                    ->orWhere('recipient_name', 'like', "%{$search}%")
                    ->orWhere('recipient_email', 'like', "%{$search}%")
                    ->orWhere('course_name', 'like', "%{$search}%")
                    ->orWhereHas('user', fn ($u) => $u->where('name', 'like', "%{$search}%")->orWhere('email', 'like', "%{$search}%")->orWhere('user_code', 'like', "%{$search}%"))
                    ->orWhereHas('course', fn ($c) => $c->where('title', 'like', "%{$search}%")->orWhereHas('category', fn ($cat) => $cat->where('name', 'like', "%{$search}%")));
            });
        }

        if ($purpose !== '') {
            $query->where('purpose_of_joining', $purpose);
        }

        if ($source !== '') {
            $query->where('generation_source', $source);
        }

        if ($status !== '') {
            $query->where('status', $status);
        }

        if ($bulkBatchId !== '') {
            $query->where('bulk_batch_id', $bulkBatchId);
        }

        if ($deliveryStatus === 'sent') {
            $query->where('released_to_student', true);
        } elseif ($deliveryStatus === 'pending') {
            $query->where('released_to_student', false);
        }

        $certs = $query->orderByDesc('id')->get()->map(fn (Certificate $c) => $this->formatCertificate($c));

        $all = Certificate::query();
        $stats = [
            'total' => (clone $all)->count(),
            'pending_send' => (clone $all)->where('released_to_student', false)->where('status', 'valid')->count(),
            'sent' => (clone $all)->where('released_to_student', true)->count(),
            'auto_generated' => (clone $all)->where('generation_source', 'auto')->count(),
            'manual_and_bulk' => (clone $all)->whereIn('generation_source', ['manual', 'bulk_upload'])->count(),
        ];

        return response()->json([
            'certificates' => $certs,
            'stats' => $stats,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $admin = $request->user()->load('role');

        $data = $request->validate([
            'recipient_name' => ['required', 'string', 'max:255'],
            'recipient_email' => ['nullable', 'email', 'max:255'],
            'purpose_of_joining' => ['required', Rule::in(Certificate::PURPOSES)],
            'course_name' => ['required', 'string', 'max:255'],
            'start_date' => ['required', 'date'],
            'end_date' => ['required', 'date', 'after_or_equal:start_date'],
            'issued_at' => ['nullable', 'date'],
        ]);

        $certificate = DB::transaction(fn () => $this->createCertificateRecord($data, 'manual', null));

        AuditLogService::record(
            'certificate.generated_manual',
            "Generated certificate {$certificate->certificate_number} for {$certificate->recipient_name} ({$certificate->purpose_of_joining} - {$certificate->course_name}).",
            $admin->id,
            $certificate->company_id,
            Certificate::class,
            $certificate->id,
            [],
            $request
        );

        return response()->json([
            'message' => "Certificate {$certificate->certificate_number} generated successfully.",
            'certificate' => $this->formatCertificate($certificate->fresh(['user', 'course', 'company', 'batch', 'sender'])),
        ], 201);
    }

    public function bulkStore(Request $request): JsonResponse
    {
        $admin = $request->user()->load('role');

        $data = $request->validate([
            'certificates' => ['required', 'array', 'min:1', 'max:200'],
            'certificates.*.recipient_name' => ['required', 'string', 'max:255'],
            'certificates.*.recipient_email' => ['nullable', 'email', 'max:255'],
            'certificates.*.purpose_of_joining' => ['required', Rule::in(Certificate::PURPOSES)],
            'certificates.*.course_name' => ['required', 'string', 'max:255'],
            'certificates.*.start_date' => ['required', 'date'],
            'certificates.*.end_date' => ['required', 'date'],
            'certificates.*.issued_at' => ['nullable', 'date'],
        ]);

        foreach ($data['certificates'] as $idx => $row) {
            if (Carbon::parse($row['end_date'])->lt(Carbon::parse($row['start_date']))) {
                $rowNum = $idx + 1;

                return response()->json([
                    'message' => "Row {$rowNum}: To Date must be on or after From Date.",
                ], 422);
            }
        }

        $bulkBatchId = 'BLK-' . now()->format('YmdHis') . '-' . strtoupper(Str::random(4));
        $created = [];

        DB::transaction(function () use ($data, $bulkBatchId, &$created) {
            foreach ($data['certificates'] as $row) {
                $created[] = $this->createCertificateRecord($row, 'bulk_upload', $bulkBatchId);
            }
        });

        AuditLogService::record(
            'certificate.generated_bulk',
            'Bulk generated ' . count($created) . " certificates (batch {$bulkBatchId}).",
            $admin->id,
            null,
            Certificate::class,
            null,
            ['bulk_batch_id' => $bulkBatchId, 'count' => count($created)],
            $request
        );

        $formatted = collect($created)->map(
            fn (Certificate $c) => $this->formatCertificate($c->fresh(['user', 'course', 'company', 'batch', 'sender']))
        )->values();

        return response()->json([
            'message' => count($created) . ' certificates generated successfully.',
            'bulk_batch_id' => $bulkBatchId,
            'certificates' => $formatted,
        ], 201);
    }

    public function send(Request $request, Certificate $certificate): JsonResponse
    {
        $admin = $request->user()->load('role');

        $data = $request->validate([
            'recipient_email' => ['nullable', 'email', 'max:255'],
        ]);

        $result = $this->deliverCertificate($certificate, $admin, $data['recipient_email'] ?? null);

        AuditLogService::record(
            'certificate.sent',
            "Sent certificate {$certificate->certificate_number} to {$certificate->recipient_name}" . ($result['email'] ? " ({$result['email']})" : '') . '.',
            $admin->id,
            $certificate->company_id,
            Certificate::class,
            $certificate->id,
            ['email_status' => $result['email_status']],
            $request
        );

        return response()->json([
            'message' => $result['message'],
            'email_status' => $result['email_status'],
            'certificate' => $this->formatCertificate($certificate->fresh(['user', 'course', 'company', 'batch', 'sender'])),
        ]);
    }

    public function sendBulk(Request $request): JsonResponse
    {
        $admin = $request->user()->load('role');

        $data = $request->validate([
            'certificate_ids' => ['required_without:bulk_batch_id', 'nullable', 'array', 'min:1'],
            'certificate_ids.*' => ['integer', 'exists:certificates,id'],
            'bulk_batch_id' => ['required_without:certificate_ids', 'nullable', 'string'],
        ]);

        $certs = Certificate::query()
            ->when(! empty($data['certificate_ids']), fn ($q) => $q->whereIn('id', $data['certificate_ids']))
            ->when(empty($data['certificate_ids']) && ! empty($data['bulk_batch_id']), fn ($q) => $q->where('bulk_batch_id', $data['bulk_batch_id']))
            ->where('status', 'valid')
            ->get();

        if ($certs->isEmpty()) {
            return response()->json(['message' => 'No valid certificates found to send.'], 422);
        }

        $releasedCount = 0;
        $emailedCount = 0;
        $loggedOnlyCount = 0;
        $missingEmailCount = 0;
        $failedEmailCount = 0;

        foreach ($certs as $cert) {
            $res = $this->deliverCertificate($cert, $admin, null);
            $releasedCount++;
            if ($res['email_status'] === 'sent') {
                $emailedCount++;
            } elseif ($res['email_status'] === 'logged_only') {
                $loggedOnlyCount++;
            } elseif ($res['email_status'] === 'no_email') {
                $missingEmailCount++;
            } elseif ($res['email_status'] === 'failed') {
                $failedEmailCount++;
            }
        }

        AuditLogService::record(
            'certificate.sent_bulk',
            "Bulk shared {$releasedCount} certificates (emailed: {$emailedCount}, logged: {$loggedOnlyCount}, no email: {$missingEmailCount}).",
            $admin->id,
            null,
            Certificate::class,
            null,
            ['count' => $releasedCount],
            $request
        );

        $summaryParts = ["{$releasedCount} certificate(s) released"];
        if ($emailedCount > 0) {
            $summaryParts[] = "{$emailedCount} emailed";
        }
        if ($loggedOnlyCount > 0) {
            $summaryParts[] = "{$loggedOnlyCount} written to mail log (SMTP not configured)";
        }
        if ($missingEmailCount > 0) {
            $summaryParts[] = "{$missingEmailCount} had no email address";
        }
        if ($failedEmailCount > 0) {
            $summaryParts[] = "{$failedEmailCount} email failed";
        }

        return response()->json([
            'message' => implode(' · ', $summaryParts) . '.',
            'released_count' => $releasedCount,
            'emailed_count' => $emailedCount,
            'logged_only_count' => $loggedOnlyCount,
            'missing_email_count' => $missingEmailCount,
            'failed_email_count' => $failedEmailCount,
        ]);
    }

    public function downloadZip(Request $request): BinaryFileResponse|JsonResponse
    {
        $data = $request->validate([
            'certificate_ids' => ['required_without:bulk_batch_id', 'nullable', 'array', 'min:1'],
            'certificate_ids.*' => ['integer', 'exists:certificates,id'],
            'bulk_batch_id' => ['required_without:certificate_ids', 'nullable', 'string'],
        ]);

        $certs = Certificate::query()
            ->when(! empty($data['certificate_ids']), fn ($q) => $q->whereIn('id', $data['certificate_ids']))
            ->when(empty($data['certificate_ids']) && ! empty($data['bulk_batch_id']), fn ($q) => $q->where('bulk_batch_id', $data['bulk_batch_id']))
            ->orderBy('id')
            ->get();

        if ($certs->isEmpty()) {
            return response()->json(['message' => 'No certificates found for ZIP download.'], 404);
        }

        $zipPath = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'pcs_certs_' . Str::random(12) . '.zip';
        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            return response()->json(['message' => 'Unable to create ZIP archive on server.'], 500);
        }

        foreach ($certs as $cert) {
            if (! $cert->pdf_path || ! str_starts_with($cert->pdf_path, 'certificates/v11-') || ! Storage::disk('local')->exists($cert->pdf_path)) {
                CertificateService::generateAndStorePdf($cert);
                $cert->refresh();
            }
            $fullPdfPath = Storage::disk('local')->path($cert->pdf_path);
            if (is_file($fullPdfPath)) {
                $safeName = preg_replace('/[^A-Za-z0-9_-]/', '_', (string) ($cert->recipient_name ?: 'Learner'));
                $entryName = "{$cert->certificate_number}_{$safeName}.pdf";
                $zip->addFile($fullPdfPath, $entryName);
            }
        }
        $zip->close();

        $downloadName = 'PCS-Certificates-' . now()->format('Ymd-His') . '.zip';

        return response()->download($zipPath, $downloadName)->deleteFileAfterSend(true);
    }

    public function destroy(Request $request, Certificate $certificate): JsonResponse
    {
        $admin = $request->user()->load('role');

        if ($certificate->pdf_path && Storage::disk('local')->exists($certificate->pdf_path)) {
            Storage::disk('local')->delete($certificate->pdf_path);
        }
        $certNo = $certificate->certificate_number;
        $certificate->delete();

        AuditLogService::record(
            'certificate.deleted',
            "Deleted certificate {$certNo}.",
            $admin->id,
            $certificate->company_id,
            Certificate::class,
            null,
            [],
            $request
        );

        return response()->json(['message' => "Certificate {$certNo} deleted."]);
    }

    private function createCertificateRecord(array $row, string $source, ?string $bulkBatchId): Certificate
    {
        $identity = CodeGeneratorService::allocateNextCertificateIdentity();
        $certNumber = $identity['code'];
        $recipientName = trim($row['recipient_name']);
        $recipientEmail = ! empty($row['recipient_email']) ? strtolower(trim($row['recipient_email'])) : null;
        $purpose = ucfirst(strtolower(trim($row['purpose_of_joining'])));
        if (! in_array($purpose, Certificate::PURPOSES, true)) {
            $purpose = 'Course';
        }
        $courseName = trim($row['course_name']);
        $startDate = Carbon::parse($row['start_date'])->toDateString();
        $endDate = Carbon::parse($row['end_date'])->toDateString();
        $issuedAt = ! empty($row['issued_at']) ? Carbon::parse($row['issued_at']) : now();

        // Try matching an existing student account by email & course by title so dashboard delivery works seamlessly
        $matchedUser = $recipientEmail
            ? User::whereRaw('LOWER(email) = ?', [$recipientEmail])->first()
            : null;
        $matchedCourse = Course::whereHas('category', fn ($q) => $q->whereRaw('LOWER(name) = ?', [strtolower($courseName)]))
            ->orWhereRaw('LOWER(title) = ?', [strtolower($courseName)])
            ->first();

        // Respect unique (user_id, course_id) if both already have a certificate row
        if ($matchedUser && $matchedCourse) {
            $existing = Certificate::where('user_id', $matchedUser->id)
                ->where('course_id', $matchedCourse->id)
                ->exists();
            if ($existing) {
                $matchedCourse = null;
            }
        }

        $verificationHash = hash('sha256', $certNumber . '|' . $recipientName . '|' . $courseName . '|' . Str::uuid());

        $certificate = Certificate::create([
            'company_id' => $matchedUser?->company_id,
            'user_id' => $matchedUser?->id,
            'course_id' => $matchedCourse?->id,
            'certificate_number' => $certNumber,
            'display_sequence' => $identity['sequence'],
            'recipient_name' => $recipientName,
            'recipient_email' => $recipientEmail,
            'purpose_of_joining' => $purpose,
            'course_name' => $courseName,
            'generation_source' => $source,
            'bulk_batch_id' => $bulkBatchId,
            'verification_hash' => $verificationHash,
            'status' => 'valid',
            'released_to_student' => false,
            'released_at' => null,
            'start_date' => $startDate,
            'end_date' => $endDate,
            'completion_date' => $endDate,
            'duration_label' => null,
            'issued_at' => $issuedAt,
        ]);

        CertificateService::generateAndStorePdf($certificate);

        return $certificate;
    }

    /**
     * @return array{email_status: string, email: ?string, message: string}
     */
    private function deliverCertificate(Certificate $certificate, User $admin, ?string $emailOverride): array
    {
        $certificate->loadMissing(['user', 'course']);

        if (! $certificate->pdf_path || ! str_starts_with($certificate->pdf_path, 'certificates/v11-') || ! Storage::disk('local')->exists($certificate->pdf_path)) {
            CertificateService::generateAndStorePdf($certificate);
            $certificate->refresh();
        }

        $email = $emailOverride
            ? strtolower(trim($emailOverride))
            : ($certificate->recipient_email ?: $certificate->user?->email);

        $matchedUserId = $certificate->user_id;
        if (! $matchedUserId && $email) {
            $matchedUser = User::whereRaw('LOWER(email) = ?', [$email])->first();
            if ($matchedUser) {
                $matchedUserId = $matchedUser->id;
            }
        }

        $updates = [
            'released_to_student' => true,
            'released_at' => $certificate->released_at ?? now(),
            'sent_to_student_at' => now(),
            'sent_by' => $admin->id,
        ];
        if ($email && $email !== $certificate->recipient_email) {
            $updates['recipient_email'] = $email;
        }
        if ($matchedUserId && ! $certificate->user_id) {
            $existsDuplicate = $certificate->course_id
                ? Certificate::where('user_id', $matchedUserId)
                    ->where('course_id', $certificate->course_id)
                    ->where('id', '!=', $certificate->id)
                    ->exists()
                : false;
            if (! $existsDuplicate) {
                $updates['user_id'] = $matchedUserId;
            }
        }
        $certificate->update($updates);
        $certificate->refresh();

        $recipientName = $certificate->recipient_name ?: $certificate->user?->name ?: 'Learner';
        $courseName = $certificate->course_name ?: $certificate->course?->title ?: 'Program';
        $purpose = $certificate->purpose_of_joining ?: 'Course';
        $fromLabel = $certificate->start_date?->format('d M Y') ?? '—';
        $toLabel = $certificate->end_date?->format('d M Y') ?? '—';

        if ($certificate->user_id) {
            TenantAccessService::notify(
                $certificate->user_id,
                'Your Certificate Is Ready!',
                "Congratulations {$recipientName}! Your {$purpose} certificate ({$certificate->certificate_number}) for {$courseName} has been sent to your dashboard. You can view and download it anytime.",
                'certificate_issued',
                '/student/certificates',
                $certificate->company_id,
                false
            );
        }

        if (! $email) {
            return [
                'email_status' => 'no_email',
                'email' => null,
                'message' => "Certificate {$certificate->certificate_number} released to dashboard. No email address was provided for email delivery.",
            ];
        }

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $verifyUrl = "{$frontendUrl}/verify/{$certificate->certificate_number}";
        $pdfFullPath = Storage::disk('local')->path($certificate->pdf_path);

        $mailable = new PlatformNotificationMail(
            mailSubject: "PCS Certificate of Completion — {$certificate->certificate_number} ({$courseName})",
            recipientName: $recipientName,
            heading: "Congratulations! Your {$purpose} Certificate is Ready",
            lines: [
                "We are proud to present your official Certificate of Completion for successfully completing the {$purpose} on {$courseName}.",
                "During the session the performance of the candidate was found to be good. We congratulate you on this accomplishment and wish you continued success in your future endeavors.",
                'Your signed PDF certificate is attached directly to this email and is also available in your PCS LearnSphere dashboard.',
            ],
            actionLabel: 'Verify Certificate Online',
            actionUrl: $verifyUrl,
            highlightBox: "Certificate Code: {$certificate->certificate_number}\nCertificate No: {$certificate->display_certificate_no}\nPurpose: {$purpose}\nProgram: {$courseName}\nDuration: {$fromLabel} to {$toLabel}",
            attachmentPath: is_file($pdfFullPath) ? $pdfFullPath : null,
            attachmentName: "{$certificate->certificate_number}-Certificate.pdf",
            attachmentMime: 'application/pdf'
        );

        $emailResult = EmailDeliveryService::send($email, $mailable, 'certificate_sent', [
            'company_id' => $certificate->company_id,
            'recipient_user_id' => $certificate->user_id,
            'related_type' => Certificate::class,
            'related_id' => $certificate->id,
        ]);

        if ($emailResult['sent']) {
            $certificate->update(['sent_email_at' => now()]);

            return [
                'email_status' => 'sent',
                'email' => $email,
                'message' => "Certificate {$certificate->certificate_number} sent to {$email} and released to student dashboard!",
            ];
        }

        if ($emailResult['status'] === 'logged_only') {
            $certificate->update(['sent_email_at' => now()]);

            return [
                'email_status' => 'logged_only',
                'email' => $email,
                'message' => "Certificate {$certificate->certificate_number} released to dashboard. Email written to server log (configure SMTP in backend/.env for live inbox delivery).",
            ];
        }

        return [
            'email_status' => 'failed',
            'email' => $email,
            'message' => "Certificate {$certificate->certificate_number} released to dashboard, but email delivery failed: {$emailResult['message']}",
        ];
    }

    private function formatCertificate(Certificate $c): array
    {
        $c->loadMissing('course.category:id,name');
        $categoryName = $c->course?->category?->name;
        $storedCourseName = trim((string) ($c->course_name ?? ''));
        $resolvedCourseName = ($categoryName && ($storedCourseName === '' || $storedCourseName === trim((string) $c->course?->title)))
            ? $categoryName
            : ($storedCourseName ?: $categoryName ?: $c->course?->title ?: 'Program');

        return [
            'id' => $c->id,
            'certificate_number' => $c->certificate_number,
            'display_certificate_no' => $c->display_certificate_no,
            'display_sequence' => $c->display_sequence,
            'recipient_name' => $c->recipient_name ?: $c->user?->name ?: 'Learner',
            'recipient_email' => $c->recipient_email ?: $c->user?->email,
            'purpose_of_joining' => $c->purpose_of_joining ?: $c->user?->purpose_of_joining ?: 'Course',
            'course_name' => $resolvedCourseName,
            'generation_source' => $c->generation_source ?: 'auto',
            'bulk_batch_id' => $c->bulk_batch_id,
            'status' => $c->status ?: 'valid',
            'start_date' => $c->start_date?->toDateString(),
            'end_date' => $c->end_date?->toDateString(),
            'completion_date' => $c->completion_date?->toDateString(),
            'issued_at' => $c->issued_at?->toIso8601String(),
            'released_to_student' => (bool) $c->released_to_student,
            'released_at' => $c->released_at?->toIso8601String(),
            'sent_to_student_at' => $c->sent_to_student_at?->toIso8601String(),
            'sent_email_at' => $c->sent_email_at?->toIso8601String(),
            'sent_by_name' => $c->sender?->name,
            'user_id' => $c->user_id,
            'user_code' => $c->user?->user_code,
            'course_id' => $c->course_id,
            'batch_name' => $c->batch?->name,
            'company_name' => $c->company?->company_name,
            'revocation_reason' => $c->revocation_reason,
        ];
    }
}
