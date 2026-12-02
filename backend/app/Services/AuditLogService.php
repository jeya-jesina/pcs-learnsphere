<?php

namespace App\Services;

use App\Models\AuditLog;
use Illuminate\Http\Request;

class AuditLogService
{
    public static function record(
        string $action,
        string $description,
        ?int $userId = null,
        ?int $companyId = null,
        ?string $auditableType = null,
        ?int $auditableId = null,
        array $metadata = [],
        ?Request $request = null
    ): AuditLog {
        $req = $request ?? request();

        return AuditLog::create([
            'company_id' => $companyId,
            'user_id' => $userId ?? $req?->user()?->id,
            'action' => $action,
            'auditable_type' => $auditableType,
            'auditable_id' => $auditableId,
            'description' => $description,
            'metadata' => empty($metadata) ? null : $metadata,
            'ip_address' => $req?->ip(),
            'user_agent' => $req?->userAgent() ? substr($req->userAgent(), 0, 500) : null,
            'created_at' => now(),
        ]);
    }
}
