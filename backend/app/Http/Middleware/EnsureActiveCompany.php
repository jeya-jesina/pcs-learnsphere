<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureActiveCompany
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        $user->loadMissing(['company', 'role']);
        if ($user->status !== 'active') {
            return response()->json(['message' => 'Your user account is inactive or suspended.'], 403);
        }

        if ($user->isSuperAdmin()) {
            return $next($request);
        }

        if (! $user->company || $user->company->status !== 'active') {
            return response()->json([
                'message' => 'Your organization account is awaiting approval or is suspended.',
                'company_status' => $user->company?->status,
            ], 403);
        }

        if ($user->company->company_type === 'vendor') {
            $expired = $user->company->subscription_expiry && $user->company->subscription_expiry->isPast();
            if ($user->company->subscription_status !== 'active' || $expired) {
                if ($expired && $user->company->subscription_status === 'active') {
                    $user->company->update(['subscription_status' => 'expired']);
                }

                return response()->json([
                    'message' => 'Your organization subscription is inactive or expired. Please renew a plan.',
                    'subscription_status' => $user->company->subscription_status,
                    'subscription_expired' => true,
                ], 403);
            }
        }

        return $next($request);
    }
}
