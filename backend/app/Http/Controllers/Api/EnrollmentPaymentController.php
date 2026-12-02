<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\Payment;
use App\Services\AuditLogService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class EnrollmentPaymentController extends Controller
{
    public function requestEnrollment(Request $request): JsonResponse
    {
        $student = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'offering_id' => ['nullable', 'integer', 'exists:company_course_offerings,id'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canAccessCourse($student, $course)) {
            return response()->json(['message' => 'This course is not available for your organization.'], 403);
        }

        $existing = Enrollment::where('user_id', $student->id)
            ->where('course_id', $course->id)
            ->whereNotIn('status', ['rejected', 'cancelled'])
            ->first();

        if ($existing) {
            return response()->json(['message' => "You already have an enrollment ({$existing->status}) for this course."], 422);
        }

        $offering = ! empty($data['offering_id'])
            ? CompanyCourseOffering::where('id', $data['offering_id'])->where('company_id', $student->company_id)->first()
            : CompanyCourseOffering::where('company_id', $student->company_id)->where('course_id', $course->id)->where('is_enabled', true)->first();

        $requiresApproval = $offering ? (bool) $offering->requires_approval : (bool) $course->requires_approval;
        $fee = $offering && $offering->custom_fee !== null ? (float) $offering->custom_fee : (float) $course->price;

        $initialStatus = $requiresApproval
            ? 'pending'
            : ($fee > 0 ? 'awaiting_payment' : 'active');

        $enrollment = Enrollment::updateOrCreate(
            ['user_id' => $student->id, 'course_id' => $course->id],
            [
                'company_id' => $student->company_id,
                'offering_id' => $offering?->id,
                'status' => $initialStatus,
                'requested_at' => now(),
                'enrolled_at' => $initialStatus === 'active' ? now() : null,
                'rejection_reason' => null,
            ]
        );

        TenantAccessService::notifySuperAdmins(
            'New Enrollment Request',
            "{$student->name} requested enrollment in {$course->title}.",
            'info',
            '/super-admin/enrollments'
        );

        AuditLogService::record('enrollment.requested', "Student {$student->email} requested enrollment in {$course->title}.", $student->id, $student->company_id, Enrollment::class, $enrollment->id, [], $request);

        return response()->json([
            'message' => $initialStatus === 'pending'
                ? 'Enrollment request submitted. Awaiting admin approval and batch allocation.'
                : ($initialStatus === 'awaiting_payment' ? 'Enrollment ready for payment.' : 'Enrolled in course successfully.'),
            'enrollment' => $enrollment->load(['course:id,title,price', 'batch:id,name,batch_code']),
        ], 201);
    }

    public function enrollmentRequests(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $status = $request->string('status')->toString();

        $query = Enrollment::with([
            'user:id,user_code,name,email',
            'company:id,company_name,vendor_code',
            'course:id,title,price,company_id',
            'batch:id,name,batch_code',
            'reviewer:id,name',
        ]);

        if ($user->isVendor()) {
            $query->where(function ($q) use ($user) {
                $q->where('company_id', $user->company_id)
                    ->orWhereHas('course', fn ($c) => $c->where('company_id', $user->company_id));
            });
        } elseif ($user->isStudent()) {
            $query->where('user_id', $user->id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if ($status) {
            $query->where('status', $status);
        }

        return response()->json(['enrollments' => $query->latest()->get()]);
    }

    public function reviewEnrollmentRequest(Request $request, Enrollment $enrollment): JsonResponse
    {
        $admin = $request->user()->load('role');
        $enrollment->load(['course', 'user']);

        $isAuthorized = $admin->isSuperAdmin()
            || ($admin->isVendor() && ((int) $enrollment->company_id === (int) $admin->company_id || (int) $enrollment->course->company_id === (int) $admin->company_id));

        if (! $isAuthorized) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in([
                'under_review',
                'trainer_required',
                'trainer_confirmed',
                'awaiting_payment',
                'active',
                'enrolled',
                'rejected',
                'cancelled',
            ])],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'rejection_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $nextStatus = $data['status'];
        if (! empty($data['batch_id'])) {
            $batch = Batch::findOrFail($data['batch_id']);
            if ((int) $batch->course_id !== (int) $enrollment->course_id) {
                return response()->json(['message' => 'Selected batch belongs to a different course.'], 422);
            }
            $currentCount = Enrollment::where('batch_id', $batch->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->count();
            if ($currentCount >= (int) $batch->max_capacity) {
                return response()->json(['message' => 'Selected batch has reached maximum capacity.'], 422);
            }
            $batch->participatingCompanies()->syncWithoutDetaching([$enrollment->company_id]);
        }

        $fee = (float) ($enrollment->offering?->custom_fee ?? $enrollment->course->price ?? 0);
        if (in_array($nextStatus, ['active', 'enrolled'], true) && $fee > 0 && ! $enrollment->payment_id && ! $admin->isSuperAdmin()) {
            $nextStatus = 'awaiting_payment';
        }

        $enrollment->update([
            'batch_id' => $data['batch_id'] ?? $enrollment->batch_id,
            'status' => $nextStatus,
            'reviewed_by' => $admin->id,
            'reviewed_at' => now(),
            'rejection_reason' => $data['rejection_reason'] ?? null,
            'enrolled_at' => in_array($nextStatus, ['active', 'enrolled'], true) ? ($enrollment->enrolled_at ?? now()) : $enrollment->enrolled_at,
        ]);

        TenantAccessService::notify(
            $enrollment->user_id,
            'Enrollment Status: ' . ucfirst(str_replace('_', ' ', $nextStatus)),
            "Your enrollment for {$enrollment->course->title} is now '{$nextStatus}'." . (! empty($data['rejection_reason']) ? " Reason: {$data['rejection_reason']}" : ''),
            in_array($nextStatus, ['active', 'enrolled', 'awaiting_payment'], true) ? 'success' : 'warning',
            $nextStatus === 'awaiting_payment' ? '/student/catalog' : "/student/courses/{$enrollment->course_id}",
            $enrollment->company_id,
            true
        );

        AuditLogService::record('enrollment.reviewed', "Enrollment #{$enrollment->id} updated to {$nextStatus}.", $admin->id, $enrollment->company_id, Enrollment::class, $enrollment->id, [], $request);

        return response()->json([
            'message' => "Enrollment updated to {$nextStatus}.",
            'enrollment' => $enrollment->fresh(['user:id,user_code,name,email', 'course:id,title', 'batch:id,name,batch_code']),
        ]);
    }

    public function createCourseOrder(Request $request): JsonResponse
    {
        $student = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canAccessCourse($student, $course)) {
            return response()->json(['message' => 'This course is not available for your company.'], 403);
        }

        $existing = Enrollment::where('user_id', $student->id)
            ->where('course_id', $course->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->first();

        if ($existing) {
            return response()->json(['message' => 'You are already enrolled in this course.'], 422);
        }

        $offering = CompanyCourseOffering::where('company_id', $student->company_id)
            ->where('course_id', $course->id)
            ->where('is_enabled', true)
            ->first();
        $amount = $offering && $offering->custom_fee !== null ? $offering->custom_fee : $course->price;

        $orderId = 'order_' . Str::random(12);
        $txRef = 'RZP_ORD_' . strtoupper(Str::random(10));

        $payment = Payment::create([
            'company_id' => $student->company_id,
            'user_id' => $student->id,
            'course_id' => $course->id,
            'payment_type' => 'course_enrollment',
            'gateway' => 'razorpay',
            'gateway_order_id' => $orderId,
            'transaction_reference' => $txRef,
            'amount' => $amount,
            'currency' => 'INR',
            'status' => 'pending',
            'payment_meta' => ['mode' => config('services.razorpay.secret', env('RAZORPAY_KEY_SECRET')) ? 'razorpay_live' : 'razorpay_sandbox'],
        ]);

        return response()->json([
            'order' => [
                'payment_id' => $payment->id,
                'gateway_order_id' => $orderId,
                'transaction_reference' => $txRef,
                'amount' => $amount,
                'currency' => 'INR',
                'course_title' => $course->title,
                'mode' => $payment->payment_meta['mode'],
            ],
        ], 201);
    }

    public function verifyCoursePayment(Request $request): JsonResponse
    {
        $student = $request->user();
        $data = $request->validate([
            'payment_id' => ['required', 'integer', 'exists:payments,id'],
            'gateway_payment_id' => ['nullable', 'string', 'max:120'],
            'gateway_order_id' => ['nullable', 'string', 'max:120'],
            'gateway_signature' => ['nullable', 'string', 'max:256'],
        ]);

        $payment = Payment::where('id', $data['payment_id'])
            ->where('user_id', $student->id)
            ->where('company_id', $student->company_id)
            ->firstOrFail();

        $razorpaySecret = config('services.razorpay.secret', env('RAZORPAY_KEY_SECRET'));
        if ($razorpaySecret && ! app()->environment('testing')) {
            $orderId = $data['gateway_order_id'] ?? $payment->gateway_order_id;
            if (empty($data['gateway_payment_id']) || empty($data['gateway_signature'])) {
                return response()->json(['message' => 'Payment gateway signature is required.'], 422);
            }
            $expected = hash_hmac('sha256', $orderId . '|' . $data['gateway_payment_id'], $razorpaySecret);
            if (! hash_equals($expected, $data['gateway_signature'])) {
                $payment->update(['status' => 'failed']);
                return response()->json(['message' => 'Payment signature verification failed.'], 422);
            }
        } elseif (! app()->environment('local', 'testing')) {
            return response()->json(['message' => 'Payment gateway credentials are not configured on the server.'], 503);
        }

        $course = Course::findOrFail($payment->course_id);

        $enrollment = DB::transaction(function () use ($payment, $student, $course, $data, $razorpaySecret) {
            $payment->update([
                'status' => 'completed',
                'paid_at' => now(),
                'payment_meta' => [
                    'mode' => $razorpaySecret ? 'razorpay_verified' : 'razorpay_sandbox',
                    'gateway_payment_id' => $data['gateway_payment_id'] ?? ('pay_sandbox_' . Str::random(10)),
                ],
            ]);

            return Enrollment::updateOrCreate(
                ['user_id' => $student->id, 'course_id' => $course->id],
                [
                    'company_id' => $student->company_id,
                    'payment_id' => $payment->id,
                    'status' => 'active',
                    'enrolled_at' => now(),
                ]
            );
        });

        TenantAccessService::notify(
            $student->id,
            'Course Enrollment Confirmed',
            "Payment verified for {$course->title}. You now have full access!",
            'success',
            "/student/courses/{$course->id}",
            $student->company_id,
            true
        );

        AuditLogService::record('payment.course_verified', "Course payment #{$payment->id} verified for {$course->title}.", $student->id, $student->company_id, Payment::class, $payment->id, [], $request);

        return response()->json([
            'message' => 'Payment verified and enrollment activated.',
            'payment' => $payment->fresh(),
            'enrollment' => $enrollment->load('course'),
        ]);
    }

    public function enrollFree(Request $request, Course $course): JsonResponse
    {
        $student = $request->user()->load('role');
        if (! TenantAccessService::canAccessCourse($student, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if ((float) $course->price > 0) {
            return response()->json(['message' => 'This is a paid course. Please complete checkout first.'], 422);
        }

        $offering = CompanyCourseOffering::where('company_id', $student->company_id)
            ->where('course_id', $course->id)
            ->where('is_enabled', true)
            ->first();

        $requiresApproval = $offering ? (bool) $offering->requires_approval : false;

        $enrollment = Enrollment::updateOrCreate(
            ['user_id' => $student->id, 'course_id' => $course->id],
            [
                'company_id' => $student->company_id,
                'offering_id' => $offering?->id,
                'status' => $requiresApproval ? 'pending' : 'active',
                'requested_at' => now(),
                'enrolled_at' => $requiresApproval ? null : now(),
            ]
        );

        return response()->json([
            'message' => $requiresApproval ? 'Enrollment request submitted for admin approval.' : 'Enrolled in free course successfully.',
            'enrollment' => $enrollment->load('course'),
        ], 201);
    }

    public function myPayments(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = Payment::with(['course:id,title', 'subscription.plan:id,name', 'company:id,company_name']);

        if ($user->isSuperAdmin()) {
            // Super admin sees all
        } elseif ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } else {
            $query->where('user_id', $user->id)->where('company_id', $user->company_id);
        }

        return response()->json(['payments' => $query->latest()->get()]);
    }
}
