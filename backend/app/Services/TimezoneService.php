<?php

namespace App\Services;

use App\Models\Company;
use App\Models\User;

class TimezoneService
{
    public const DEFAULT_TIMEZONE = 'Asia/Kolkata';

    private const LOCATION_RULES = [
        'Asia/Kolkata' => [
            'india', 'tamil nadu', 'tamilnadu', 'chennai', 'coimbatore', 'madurai', 'trichy',
            'bangalore', 'bengaluru', 'karnataka', 'mumbai', 'pune', 'maharashtra', 'delhi',
            'new delhi', 'noida', 'gurgaon', 'gurugram', 'hyderabad', 'telangana', 'andhra',
            'kerala', 'kochi', 'kolkata', 'west bengal', 'ahmedabad', 'gujarat', 'jaipur',
            'rajasthan', 'lucknow', 'uttar pradesh', 'chandigarh', 'punjab', 'odisha', 'indore',
        ],
        'America/New_York' => [
            'new york', 'nyc', 'boston', 'massachusetts', 'florida', 'miami', 'georgia',
            'atlanta', 'new jersey', 'pennsylvania', 'virginia', 'north carolina', 'washington dc',
            'toronto', 'ontario', 'montreal', 'quebec', 'eastern time',
        ],
        'America/Chicago' => [
            'texas', 'austin', 'dallas', 'houston', 'chicago', 'illinois', 'minnesota',
            'central time', 'mexico city',
        ],
        'America/Denver' => [
            'colorado', 'denver', 'arizona', 'phoenix', 'utah', 'mountain time',
        ],
        'America/Los_Angeles' => [
            'california', 'san francisco', 'los angeles', 'silicon valley', 'san jose',
            'seattle', 'washington', 'oregon', 'vancouver', 'pacific time',
        ],
        'Europe/London' => [
            'united kingdom', 'uk', 'london', 'manchester', 'birmingham', 'england', 'scotland',
            'ireland', 'dublin',
        ],
        'Europe/Berlin' => [
            'germany', 'berlin', 'munich', 'frankfurt', 'france', 'paris', 'netherlands',
            'amsterdam', 'spain', 'madrid', 'italy', 'rome', 'milan', 'switzerland', 'zurich',
        ],
        'Asia/Dubai' => [
            'uae', 'united arab emirates', 'dubai', 'abu dhabi', 'sharjah', 'oman', 'muscat',
        ],
        'Asia/Riyadh' => [
            'saudi arabia', 'riyadh', 'jeddah', 'qatar', 'doha', 'kuwait', 'bahrain',
        ],
        'Asia/Singapore' => [
            'singapore', 'malaysia', 'kuala lumpur',
        ],
        'Asia/Tokyo' => [
            'japan', 'tokyo', 'osaka',
        ],
        'Australia/Sydney' => [
            'australia', 'sydney', 'melbourne', 'brisbane',
        ],
        'Pacific/Auckland' => [
            'new zealand', 'auckland', 'wellington',
        ],
    ];

    public static function isValidTimezone(?string $timezone): bool
    {
        if (! $timezone) {
            return false;
        }

        return in_array($timezone, timezone_identifiers_list(), true);
    }

    public static function inferFromLocation(?string ...$parts): ?string
    {
        $combined = strtolower(trim(implode(' ', array_filter($parts))));
        if ($combined === '') {
            return null;
        }

        foreach (self::LOCATION_RULES as $tz => $keywords) {
            foreach ($keywords as $keyword) {
                if (preg_match('/\b' . preg_quote($keyword, '/') . '\b/i', $combined) === 1) {
                    return $tz;
                }
            }
        }

        return null;
    }

    public static function resolveForCompany(?Company $company): string
    {
        if ($company && self::isValidTimezone($company->timezone)) {
            return $company->timezone;
        }

        if ($company) {
            $inferred = self::inferFromLocation($company->state, $company->district, $company->address);
            if ($inferred) {
                return $inferred;
            }
        }

        return self::DEFAULT_TIMEZONE;
    }

    public static function resolveForUser(?User $user): string
    {
        if (! $user) {
            return self::DEFAULT_TIMEZONE;
        }

        if (self::isValidTimezone($user->timezone)) {
            return $user->timezone;
        }

        $user->loadMissing('company');

        return self::resolveForCompany($user->company);
    }
}
