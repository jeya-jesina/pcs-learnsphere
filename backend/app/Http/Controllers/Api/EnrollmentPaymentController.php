<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\Payment;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class EnrollmentPaymentController extends Controller
{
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
            ->whereIn('status', ['active', 'completed'])
            ->first();

        if ($existing) {
            return response()->json(['message' => 'You are already enrolled in this course.'], 422);
        }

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
            'amount' => $course->price,
            'currency' => 'INR',
            'status' => 'pending',
            'payment_meta' => ['mode' => 'razorpay_test'],
        ]);

        return response()->json([
            'order' => [
                'payment_id' => $payment->id,
                'gateway_order_id' => $orderId,
                'transaction_reference' => $txRef,
                'amount' => $course->price,
                'currency' => 'INR',
                'course_title' => $course->title,
                'mode' => 'razorpay_test',
            ],
        ], 201);
    }

    public function verifyCoursePayment(Request $request): JsonResponse
    {
        $student = $request->user();
        $data = $request->validate([
            'payment_id' => ['required', 'integer', 'exists:payments,id'],
            'gateway_payment_id' => ['nullable', 'string', 'max:120'],
        ]);

        $payment = Payment::where('id', $data['payment_id'])
            ->where('user_id', $student->id)
            ->where('company_id', $student->company_id)
            ->firstOrFail();

        $course = Course::findOrFail($payment->course_id);

        $enrollment = DB::transaction(function () use ($payment, $student, $course, $data) {
            $payment->update([
                'status' => 'completed',
                'paid_at' => now(),
                'payment_meta' => [
                    'mode' => 'razorpay_test',
                    'gateway_payment_id' => $data['gateway_payment_id'] ?? ('pay_test_' . Str::random(10)),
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
            $student->company_id
        );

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

        $enrollment = Enrollment::updateOrCreate(
            ['user_id' => $student->id, 'course_id' => $course->id],
            [
                'company_id' => $student->company_id,
                'status' => 'active',
                'enrolled_at' => now(),
            ]
        );

        return response()->json([
            'message' => 'Enrolled in free course successfully.',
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
