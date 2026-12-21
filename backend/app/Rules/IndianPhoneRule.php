<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class IndianPhoneRule implements ValidationRule
{
    public const REGEX = '/^[6-9]\d{9}$/';

    /**
     * Validate that the value is an exact 10-digit Indian mobile number (digits only, starting with 6-9).
     */
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value) && ! is_numeric($value)) {
            $fail('Please enter a valid 10-digit Indian mobile number.');
            return;
        }

        $phone = trim((string) $value);

        if ($phone === '') {
            return;
        }

        if (preg_match('/[^0-9]/', $phone)) {
            $fail('Phone number must contain only digits (no letters, spaces, or special characters).');
            return;
        }

        if (strlen($phone) !== 10) {
            $fail('Phone number must be exactly 10 digits.');
            return;
        }

        if (! preg_match(self::REGEX, $phone)) {
            $fail('Indian mobile number must start with 6, 7, 8, or 9.');
        }
    }
}
