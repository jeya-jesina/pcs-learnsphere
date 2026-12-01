<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();
        if (! $user) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        $user->loadMissing('role');
        if (! $user->role || ! in_array($user->role->name, $roles, true)) {
            return response()->json([
                'message' => 'Forbidden: you do not have permission to access this resource.',
            ], 403);
        }

        return $next($request);
    }
}
