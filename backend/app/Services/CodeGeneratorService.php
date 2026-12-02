<?php

namespace App\Services;

use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\User;
use Illuminate\Support\Str;

class CodeGeneratorService
{
    public static function vendorCode(): string
    {
        do {
            $code = 'VND-' . date('Y') . '-' . strtoupper(Str::random(5));
        } while (Company::where('vendor_code', $code)->exists());

        return $code;
    }

    public static function userCode(string $prefix = 'USR'): string
    {
        $clean = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $prefix) ?: 'USR');
        do {
            $code = $clean . '-' . date('y') . strtoupper(Str::random(6));
        } while (User::where('user_code', $code)->exists());

        return $code;
    }

    public static function batchCode(): string
    {
        do {
            $code = 'BCH-' . date('Y') . '-' . strtoupper(Str::random(5));
        } while (Batch::where('batch_code', $code)->exists());

        return $code;
    }

    public static function certificateNumber(): string
    {
        do {
            $code = 'PCS-CERT-' . date('Y') . '-' . strtoupper(Str::random(8));
        } while (Certificate::where('certificate_number', $code)->exists());

        return $code;
    }
}
