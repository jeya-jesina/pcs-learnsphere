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

        $user->load(['company', 'role']);
        if ($user->status !== 'active') {
            return response()->json(['message' => 'Your user account is inactive or suspended.'], 403);
        }

        if ($user->isSuperAdmin()) {
            return $next($request);
        }

        if (! $user->company || in_array($user->company->status, ['suspended', 'rejected', 'inactive'], true)) {
            return response()->json([
                'message' => 'Your organization account is suspended or disabled. Please contact PCS Super Admin.',
                'company_status' => $user->company?->status,
            ], 403);
        }

        return $next($request);
    }
}
