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
                'message' => 'Your organization account is awaiting approval or is inactive.',
                'company_status' => $user->company?->status,
            ], 403);
        }

        return $next($request);
    }
}
