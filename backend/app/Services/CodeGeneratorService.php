<?php

namespace App\Services;

use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\Institution;
use App\Models\User;
use Illuminate\Support\Str;

class CodeGeneratorService
{
    public static function institutionCode(): string
    {
        do {
            $code = 'INS-' . date('Y') . '-' . random_int(1000, 9999);
        } while (Institution::where('institution_code', $code)->exists());

        return $code;
    }

    public static function institutionUserCode(string $type = 'institution'): string
    {
        $prefix = $type === 'college_management' ? 'CLG' : 'INS';
        do {
            $code = $prefix . '-' . date('Y') . '-' . random_int(1000, 9999);
        } while (User::where('user_code', $code)->exists());

        return $code;
    }

    public static function properPassword(string $seedName = 'LearnSphere'): string
    {
        $words = preg_split('/[^A-Za-z]+/', trim($seedName), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $base = '';

        foreach ($words as $word) {
            $clean = ucfirst(strtolower($word));
            if ($base === '') {
                $base = $clean;
                if (strlen($base) < 4) {
                    continue;
                }
                break;
            }
            $base .= $clean;
            if (strlen($base) >= 5) {
                break;
            }
        }

        $base = preg_replace('/[^A-Za-z]/', '', $base);
        if (strlen($base) < 4) {
            $base = 'PcsLearn';
        }
        if (strlen($base) > 10) {
            $base = substr($base, 0, 10);
        }

        return $base . '@' . random_int(1000, 9999);
    }

    /**
     * Atomically allocate the next unique sequential organization number and code.
     * Should be called inside a DB transaction when provisioning or approving an organization.
     *
     * @return array{organization_number: int, organization_code: string, organization_label: string}
     */
    public static function allocateNextOrganizationIdentity(): array
    {
        $maxNumber = (int) Company::whereNotNull('organization_number')
            ->lockForUpdate()
            ->max('organization_number');

        $nextNumber = $maxNumber + 1;
        while (Company::where('organization_number', $nextNumber)->exists()) {
            $nextNumber++;
        }

        $code = 'ORG-' . str_pad((string) $nextNumber, 3, '0', STR_PAD_LEFT);
        while (
            Company::where('organization_code', $code)->exists()
            || Company::where('vendor_code', $code)->exists()
        ) {
            $nextNumber++;
            $code = 'ORG-' . str_pad((string) $nextNumber, 3, '0', STR_PAD_LEFT);
        }

        return [
            'organization_number' => $nextNumber,
            'organization_code' => $code,
            'organization_label' => "Organization {$nextNumber}",
        ];
    }

    public static function organizationCode(): string
    {
        do {
            $code = 'ORG-' . date('Y') . '-' . strtoupper(Str::random(5));
        } while (
            Company::where('organization_code', $code)->exists()
            || Company::where('vendor_code', $code)->exists()
        );

        return $code;
    }

    public static function trainerCode(): string
    {
        do {
            $code = 'TRN-' . date('Y') . '-' . random_int(10000, 99999);
        } while (User::where('user_code', $code)->exists());

        return $code;
    }

    public static function studentCode(): string
    {
        do {
            $code = 'STD-' . date('Y') . '-' . strtoupper(Str::random(5));
        } while (User::where('user_code', $code)->exists());

        return $code;
    }

    public static function userCode(string $prefix = 'USR', ?string $role = null): string
    {
        if ($role === 'trainer') {
            return self::trainerCode();
        }
        if ($role === 'student') {
            return self::studentCode();
        }

        $clean = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $prefix) ?: 'USR');
        do {
            $code = $clean . '-' . date('y') . strtoupper(Str::random(6));
        } while (User::where('user_code', $code)->exists());

        return $code;
    }

    public static function courseCode(?string $title = null): string
    {
        $words = preg_split('/[^A-Za-z]+/', (string) $title, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $prefix = '';
        foreach ($words as $word) {
            if (strlen($word) >= 2) {
                $prefix = strtoupper(substr($word, 0, 4));
                break;
            }
        }
        if ($prefix === '') {
            $prefix = date('Y');
        }

        do {
            $code = 'CRS-' . $prefix . '-' . random_int(100, 999);
        } while (Course::where('course_code', $code)->exists());

        return $code;
    }

    public static function batchCode(): string
    {
        do {
            $code = 'BCH-' . date('Y') . '-' . strtoupper(Str::random(5));
        } while (Batch::where('batch_code', $code)->exists());

        return $code;
    }

    /**
     * Allocate the next sequential PCS certificate code (e.g. PCS001, PCS002, ...).
     *
     * @return array{sequence: int, code: string}
     */
    public static function allocateNextCertificateIdentity(): array
    {
        $maxSeq = (int) (Certificate::query()->max('display_sequence') ?? 0);

        $existingCodes = Certificate::query()
            ->where('certificate_number', 'like', 'PCS%')
            ->pluck('certificate_number');

        foreach ($existingCodes as $existing) {
            if (is_string($existing) && preg_match('/^PCS(\d+)$/i', $existing, $m)) {
                $num = (int) $m[1];
                if ($num > $maxSeq) {
                    $maxSeq = $num;
                }
            }
        }

        $next = $maxSeq + 1;
        do {
            $code = 'PCS' . str_pad((string) $next, 3, '0', STR_PAD_LEFT);
            $exists = Certificate::where('certificate_number', $code)->exists();
            if ($exists) {
                $next++;
            }
        } while ($exists);

        return [
            'sequence' => $next,
            'code' => $code,
        ];
    }

    public static function certificateNumber(): string
    {
        return self::allocateNextCertificateIdentity()['code'];
    }
}
