<?php

namespace App\Services;

use App\Models\User;

class ChatPiiProtectionService
{
    public const RESTRICTION_MESSAGE = 'Personal information sharing is not allowed in this chat. For your privacy and security, sharing phone numbers, email addresses, or other personal contact details is restricted.';

    public const ERROR_CODE = 'PII_BLOCKED';

    /**
     * Restrict personal contact sharing for Students and Trainers.
     * Super Admin permissions remain unchanged.
     */
    public static function isRestrictedForUser(?User $user): bool
    {
        if (! $user) {
            return false;
        }

        $user->loadMissing('role');

        return $user->isStudent() || $user->isTrainer();
    }

    /**
     * Check whether any non-empty text value in the list contains restricted PII.
     * Never returns or logs the detected personal information.
     *
     * @param  array<int, string|null>  $texts
     */
    public static function containsAnyPii(array $texts): bool
    {
        foreach ($texts as $text) {
            if (is_string($text) && self::containsPersonalInformation($text)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Check an uploaded attachment's original filename for restricted PII,
     * normalizing underscore/hyphen separators while preserving valid date/time stamps.
     */
    public static function containsFilenamePii(?string $rawFilename): bool
    {
        if (! is_string($rawFilename) || trim($rawFilename) === '') {
            return false;
        }

        if (self::containsPersonalInformation($rawFilename)) {
            return true;
        }

        $stem = preg_replace('/\.[a-z0-9]{1,10}$/i', '', trim($rawFilename)) ?? trim($rawFilename);
        if ($stem === '') {
            return false;
        }

        // Mask safe filename date/time stamps before normalizing separators so valid timestamps are not flagged.
        $masked = preg_replace([
            '/(?<!\d)\d{4}[_\-\.]\d{2}[_\-\.]\d{2}(?!\d)/',
            '/(?<!\d)\d{2}[_\-\.]\d{2}[_\-\.]\d{4}(?!\d)/',
            '/(?<!\d)\d{2}[_\-\.]\d{2}[_\-\.]\d{2}(?!\d)/',
            '/(?<!\d)(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d)/',
        ], ' ', $stem) ?? $stem;

        $spaced = trim(preg_replace('/[_\s]+/u', ' ', $masked) ?? $masked);
        if ($spaced !== '' && self::containsPersonalInformation($spaced)) {
            return true;
        }

        // Social contact link domains where "/" cannot appear in filenames (e.g. wa.me_link.txt, t.me-handle.pdf).
        if ($spaced !== '' && preg_match('/\b(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|telegram\.dog|instagram\.com|instagr\.am|facebook\.com|fb\.com|fb\.me|m\.me|snapchat\.com|discord\.gg|linkedin\.com|twitter\.com|x\.com)\b/i', $spaced) === 1) {
            return true;
        }

        $hyphenSpaced = trim(preg_replace('/[-_\s]+/u', ' ', $masked) ?? $masked);

        return $hyphenSpaced !== '' && self::containsPersonalInformation($hyphenSpaced);
    }

    /**
     * Detect phone numbers, emails, WhatsApp/off-platform contact requests,
     * personal residential addresses, and social media contact handles.
     */
    public static function containsPersonalInformation(?string $rawText): bool
    {
        if (! is_string($rawText) || trim($rawText) === '') {
            return false;
        }

        // Remove zero-width / soft-hyphen obfuscation characters and collapse weird whitespace.
        $text = preg_replace('/[\x{200B}-\x{200D}\x{FEFF}\x{00AD}]+/u', '', $rawText) ?? $rawText;
        $text = preg_replace('/\s+/u', ' ', trim($text)) ?? trim($text);

        if ($text === '') {
            return false;
        }

        if (
            self::containsEmail($text)
            || self::containsSocialContactLink($text)
            || self::containsDirectContactPhrase($text)
            || self::containsSocialHandle($text)
            || self::containsResidentialAddress($text)
            || self::containsPhoneNumber($text)
        ) {
            return true;
        }

        return false;
    }

    private static function containsEmail(string $text): bool
    {
        // Standard (no whitespace around @) email addresses across all domains
        if (preg_match('/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}(?!\s*\()/i', $text) === 1) {
            return true;
        }

        // Lightly spaced emails like "user @ gmail . com" (avoid matching code decorators like "use @app.route(")
        if (preg_match_all('/(?<![a-z0-9._%+\-])[a-z0-9._%+\-]+\s*@\s*([a-z0-9.\-]+\s*\.\s*[a-z]{2,})(?!\s*\()/i', $text, $spacedMatches, PREG_SET_ORDER)) {
            $codeWords = ['use', 'uses', 'using', 'with', 'via', 'try', 'add', 'write', 'call', 'see', 'like', 'decorator', 'annotation'];
            foreach ($spacedMatches as $match) {
                $local = strtolower(trim(explode('@', $match[0])[0] ?? ''));
                if (in_array($local, $codeWords, true)) {
                    continue;
                }
                return true;
            }
        }

        $patterns = [
            // mailto: scheme
            '/\bmailto\s*:/i',
            // Bracketed obfuscation like user [at] gmail [dot] com or user(at)domain.com
            '/[a-z0-9._%+\-]+\s*(?:\[\s*at\s*\]|\(\s*at\s*\)|\{\s*at\s*\})\s*[a-z0-9.\-]+\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}|\.)\s*[a-z]{2,}/i',
            // Word-based obfuscation on common email providers
            '/[a-z0-9._%+\-]+\s+at\s+(?:gmail|yahoo|outlook|hotmail|icloud|protonmail|proton|zoho|live|aol|rediffmail|ymail|gmx|mail)(?:\s*(?:dot|\.)\s*(?:com|in|org|net|edu|gov|co|io|ai|uk|us|info|me|biz))+/i',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $text) === 1) {
                return true;
            }
        }

        return false;
    }

    private static function containsSocialContactLink(string $text): bool
    {
        $patterns = [
            '/\btel\s*:/i',
            '/\bskype\s*:/i',
            '/\b(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|telegram\.dog)\//i',
            '/\b(?:instagram\.com|instagr\.am|facebook\.com|fb\.com|fb\.me|m\.me|snapchat\.com|discord\.gg|discord\.com\/users|linkedin\.com\/in|twitter\.com|x\.com)\//i',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $text) === 1) {
                return true;
            }
        }

        return false;
    }

    private static function containsDirectContactPhrase(string $text): bool
    {
        $patterns = [
            // Explicit personal contact / privacy bypass phrasing
            '/\b(?:personal\s+contact(?:\s+info(?:rmation)?|\s+details?|\s+number|\s+no\.?|\s+email|\s+mail|\s+id)?|my\s+personal\s+(?:details?|info(?:rmation)?|number|phone|mobile|cell|email|mail|id|address|whatsapp|insta|instagram|telegram|handle|username))\b/i',
            '/\b(?:contact|reach|message|msg|text|sms|ping|call|ring|dial|mail|email|dm|pm|inbox|whatsapp|whats\s*app|wats\s*app)\s+me\s+(?:personally|directly|privately|offline|outside)\b/i',
            '/\b(?:whatsapp|whats\s*app|wats\s*app|what\'?s\s*app)\s+me\b/i',
            '/\b(?:contact|reach|message|msg|text|sms|ping|call|ring|mail|email|dm|pm|add|follow|find|connect(?:\s+with)?|chat(?:\s+with)?)\s+me\s+(?:on|at|via)\s+(?:my\s+)?(?:whatsapp|whats\s*app|wats\s*app|what\'?s\s*app|telegram|insta(?:gram)?|snap(?:chat)?|facebook|fb|linkedin|twitter|discord|skype|phone|mobile|cell|email|mail|gmail|personal\b)/i',
            '/\b(?:my\s+(?:phone|mobile|mob|cell|whatsapp|whats\s*app|wats\s*app|contact|alternate|alt|home|office|secondary|backup)\s*(?:no\.?|num(?:ber)?|id)?\s*(?:is|:|=|-)|\bmy\s+number\s*(?:is|:|=|-))/i',
            '/\b(?:alternate|alt)\s+(?:phone|mobile|contact|number|no\.?)\b/i',
            '/\b(?:my\s+(?:email|e-mail|mail|gmail|yahoo|outlook)\s*(?:id|address|addr)?\s*(?:is|:|=|-)|(?:email|e-mail|mail)\s+me\s+(?:at|on|to)\b|send\s+(?:me\s+)?an?\s+(?:email|e-mail|mail|dm|pm|whatsapp|text|sms)\b)/i',
            '/\b(?:dm|pm|inbox|ping)\s+me\b/i',
            '/\b(?:my\s+)?(?:whatsapp|whats\s*app|wats\s*app|instagram|insta|telegram|snapchat|snap|facebook|fb|linkedin|twitter|discord|skype)\s+(?:id|handle|username|user\s*name|no\.?|number|num|contact|profile|account|link)\b/i',
            '/\b(?:my\s+(?:whatsapp|whats\s*app|wats\s*app|instagram|insta|telegram|snapchat|snap|facebook|fb|linkedin|twitter|discord|skype)|on\s+(?:my\s+)?(?:whatsapp|whats\s*app|wats\s*app))\b/i',
            '/\b(?:call|ring|dial|text|sms)\s+me\s*(?:at|on|@|:)?\s*\+?\d/i',
            '/\bcontact\s+me\s+(?:at|on)\s*\+?\d/i',
            '/\b(?:here\s+is|this\s+is|below\s+is)\s+my\s+(?:personal|contact|phone|mobile|number|email|mail|whatsapp|insta(?:gram)?|telegram|address)\b/i',
            '/\b(?:phone|mobile|whatsapp|contact)\s+number\s*(?:is|:|=)\s*\S+/i',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $text) === 1) {
                return true;
            }
        }

        return false;
    }

    private static function containsSocialHandle(string $text): bool
    {
        // Social keyword followed by @handle or explicit username assignment
        $contextualPatterns = [
            '/\b(?:instagram|insta|telegram|tg|snapchat|snap|facebook|fb|linkedin|twitter|discord|skype)\s*(?:id|handle|username|user\s*name)?\s*(?:is|:|=|at|-)\s*@?[a-z][a-z0-9._\-]{2,31}\b/i',
            '/\bx\s+(?:handle|id|username)\s*(?:is|:|=|-)\s*@?[a-z][a-z0-9._\-]{2,31}\b/i',
            '/\bmy\s+(?:handle|username|user\s*name|insta(?:gram)?|telegram|tg|snap(?:chat)?|twitter|x|discord|skype|fb|facebook|linkedin)\s*(?:id|handle|username)?\s*(?:is|:|=|-)\s*@?[a-z][a-z0-9._\-]{2,31}\b/i',
            '/\b(?:follow|add|dm|pm|ping|text|msg|message|contact|reach|find)\s+(?:me\s+)?(?:at|on|@)?\s*@[a-z][a-z0-9._]{2,31}\b/i',
        ];

        $ignoredHandles = [
            'app', 'route', 'override', 'decorator', 'staticmethod', 'classmethod',
            'property', 'dataclass', 'component', 'autowired', 'getmapping', 'postmapping',
            'media', 'import', 'keyframes', 'tailwind', 'layer', 'apply', 'param',
            'return', 'throws', 'deprecated', 'echo', 'pytest', 'fixture', 'test',
            'everyone', 'all', 'here', 'channel',
            'true', 'false', 'null', 'none', 'undefined', 'not', 'empty', 'working',
            'open', 'closed', 'ready', 'valid', 'invalid', 'required', 'optional',
        ];

        foreach ($contextualPatterns as $pattern) {
            if (preg_match_all($pattern, $text, $matches, PREG_SET_ORDER)) {
                foreach ($matches as $match) {
                    $full = $match[0];
                    if (preg_match('/@([a-z][a-z0-9._]{2,31})/i', $full, $hm) === 1) {
                        $handle = strtolower($hm[1]);
                        if (in_array($handle, $ignoredHandles, true) || str_contains($handle, 'app.')) {
                            continue;
                        }
                    }

                    return true;
                }
            }
        }

        return false;
    }

    private static function containsResidentialAddress(string $text): bool
    {
        $patterns = [
            // Explicit residential / home address phrasing
            '/\b(?:my\s+(?:home|residential|personal|current|permanent)\s+address|residential\s+address|home\s+address|personal\s+address|my\s+address\s*(?:is|:|=)|here\s+is\s+my\s+address|i\s+live\s+at|staying\s+at\s+(?:flat|house|door|plot|no\.?|#))\b/i',
            // Door / Flat / House / Apt / Plot + street/area indicator
            '/\b(?:flat|apt|apartment|house|h\.?\s*no|door|d\.?\s*no|plot|villa|bungalow|quarter|room)\s*(?:no\.?|number|#)?\s*[:\-]?\s*[a-z0-9\-\/]+.{0,60}\b(?:street|st\.?|road|rd\.?|nagar|colony|layout|avenue|ave\.?|lane|ln\.?|sector|phase|block|enclave|residency|apartments?|towers?|extension|extn|cross|main)\b/i',
            // Building number + comma/name + street/road/nagar
            '/\b(?:no\.?|#)\s*\d+[a-z\-\/]*\s*,?\s*[a-z0-9\s]{2,45}\b(?:street|st\.?|road|rd\.?|nagar|colony|layout|avenue|ave\.?|lane|ln\.?|cross|main|sector|phase)\b/i',
            // Postal / PIN / ZIP code labeled with 5-6 digits
            '/\b(?:pin\s*code|pincode|postal\s*code|zip\s*code)\s*[:\-]?\s*\d{5,6}\b/i',
            // Address locality followed by 6-digit Indian PIN code
            '/\b(?:street|road|nagar|colony|layout|avenue|lane|sector|phase|enclave|residency|apartments?)\b.{0,50}\b[1-9]\d{5}\b/i',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $text) === 1) {
                return true;
            }
        }

        return false;
    }

    private static function containsPhoneNumber(string $text): bool
    {
        // Strip safe non-phone patterns (dates, times, official meeting URLs) before digit scanning.
        $sanitized = preg_replace([
            '/\b\d{4}[-\/]\d{1,2}[-\/]\d{1,2}\b/',
            '/\b\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}\b/',
            '/\b\d{1,2}:\d{2}(?::\d{2})?\b/',
        ], ' ', $text) ?? $text;

        // 1. Explicit international phone numbers (+91 98765 43210, +1 (555) 123-4567, +91-98765-43210)
        if (preg_match_all('/(?<!\w)\+\d{1,3}[\s.\-()]*(?:\d[\s.\-()]*){7,13}\d(?!\d)/', $sanitized, $intlMatches)) {
            foreach ($intlMatches[0] as $candidate) {
                $digits = preg_replace('/\D/', '', $candidate) ?? '';
                if (strlen($digits) >= 8 && strlen($digits) <= 15) {
                    return true;
                }
            }
        }

        // 2. Indian 10-digit mobile numbers with optional 0/91 prefix and optional separators
        if (preg_match('/(?<!\d)(?:(?:0|91)[\s.\-()]*)?[6-9](?:[\s.\-()]*\d){9}(?!\d)/', $sanitized) === 1) {
            return true;
        }

        // 3. Separated digit groups totaling 9-15 digits (e.g., 987-654-3210, 9876 543 210, (555) 123-4567)
        if (preg_match_all('/(?<!\d)\(?\d{2,5}\)?(?:[\s.\-]+\(?\d{2,6}\)?){1,5}(?!\d)/', $sanitized, $groupMatches)) {
            foreach ($groupMatches[0] as $candidate) {
                $digits = preg_replace('/\D/', '', $candidate) ?? '';
                if (strlen($digits) >= 9 && strlen($digits) <= 15) {
                    return true;
                }
            }
        }

        // 4. Continuous 9-15 digit sequences (e.g., 9876543210, 919876543210, 04423456789)
        if (preg_match('/(?<!\d)\d{9,15}(?!\d)/', $sanitized) === 1) {
            return true;
        }

        // 5. Shorter (7-8 digit) phone numbers appearing near contact keywords
        if (preg_match('/\b(?:phone|mobile|mob|number|no\.?|num|cell|call|whatsapp|wa|contact|alt|alternate|ring|reach|text|sms|dial|ph)\b.{0,25}(?:\d[\s.\-()]*){7,15}/i', $sanitized) === 1) {
            return true;
        }

        // 6. Spelled-out phone numbers (7+ consecutive digit words)
        if (preg_match('/\b(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|oh)[\s,\-]+){6,}(?:zero|one|two|three|four|five|six|seven|eight|nine|oh)\b/i', $sanitized) === 1) {
            return true;
        }

        return false;
    }
}
