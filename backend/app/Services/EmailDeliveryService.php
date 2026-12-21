<?php

namespace App\Services;

use App\Mail\PlatformNotificationMail;
use App\Models\EmailLog;
use App\Models\Role;
use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class EmailDeliveryService
{
    /**
     * Send an email immediately and persist verified delivery status in email_logs.
     * Sensitive credentials are masked in stored payloads and error logs.
     */
    public static function send(
        string $toEmail,
        PlatformNotificationMail $mailable,
        string $eventType = 'general',
        array $context = [],
        ?EmailLog $existingLog = null
    ): array {
        $mailer = (string) config('mail.default', 'log');

        $safeHighlight = self::sanitizeHighlight($mailable->highlightBox);
        $safeActionUrl = self::sanitizeUrl($mailable->actionUrl);
        $safeLines = array_map(
            fn ($line) => is_string($line) ? self::sanitizeInlineTokens($line) : $line,
            is_array($mailable->lines) ? $mailable->lines : []
        );

        $payload = [
            'recipient_name' => $mailable->recipientName,
            'heading' => $mailable->heading,
            'lines' => $safeLines,
            'action_label' => $mailable->actionLabel,
            'highlight_preview' => $safeHighlight,
        ];

        if ($existingLog) {
            $existingLog->update([
                'payload' => $payload,
                'action_url' => $safeActionUrl,
            ]);
            $log = $existingLog;
        } else {
            $log = EmailLog::create([
                'company_id' => $context['company_id'] ?? null,
                'recipient_user_id' => $context['recipient_user_id'] ?? null,
                'recipient_email' => $toEmail,
                'recipient_name' => $mailable->recipientName,
                'event_type' => $eventType,
                'subject' => $mailable->mailSubject,
                'heading' => $mailable->heading,
                'payload' => $payload,
                'action_url' => $safeActionUrl,
                'status' => 'queued',
                'mailer' => $mailer,
                'attempts' => 0,
                'related_type' => $context['related_type'] ?? null,
                'related_id' => $context['related_id'] ?? null,
            ]);
        }

        $attempts = ((int) $log->attempts) + 1;

        try {
            Mail::to($toEmail)->send($mailable);

            // Outside automated test runner, Laravel's `log` mailer writes to storage/logs/laravel.log
            // rather than delivering via SMTP. Report that honestly instead of claiming delivery.
            if ($mailer === 'log' && ! app()->environment('testing')) {
                $note = 'Mail driver is set to "log" (SMTP is not configured in backend/.env). Message written to server log only.';
                $log->update([
                    'status' => 'logged_only',
                    'mailer' => $mailer,
                    'error_message' => $note,
                    'attempts' => $attempts,
                    'last_attempt_at' => now(),
                ]);

                return [
                    'sent' => false,
                    'status' => 'logged_only',
                    'message' => $note,
                    'email_log' => $log->fresh(),
                ];
            }

            $log->update([
                'status' => 'sent',
                'mailer' => $mailer,
                'error_message' => null,
                'attempts' => $attempts,
                'sent_at' => now(),
                'last_attempt_at' => now(),
            ]);

            return [
                'sent' => true,
                'status' => 'sent',
                'message' => 'Email delivered successfully.',
                'email_log' => $log->fresh(),
            ];
        } catch (\Throwable $e) {
            $safeError = self::sanitizeError($e->getMessage());

            Log::warning('Email delivery failed', [
                'email_log_id' => $log->id,
                'event_type' => $eventType,
                'to' => $toEmail,
                'mailer' => $mailer,
                'error' => $safeError,
            ]);

            $log->update([
                'status' => 'failed',
                'mailer' => $mailer,
                'error_message' => $safeError,
                'attempts' => $attempts,
                'last_attempt_at' => now(),
            ]);

            return [
                'sent' => false,
                'status' => 'failed',
                'message' => $safeError,
                'email_log' => $log->fresh(),
            ];
        }
    }

    /**
     * Safely retry/resend a failed or logged email.
     * For credential creation emails, rotates to a fresh temporary password (never resends stored plaintext).
     */
    public static function resend(EmailLog $log, ?User $actor = null): array
    {
        $credentialEvents = ['organization_created', 'vendor_created', 'trainer_created', 'trainer_allocated', 'student_created', 'user_created', 'institution_created', 'college_management_created'];
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        if (in_array($log->event_type, $credentialEvents, true) && $log->recipient_user_id) {
            $targetUser = User::with(['role', 'company'])->find($log->recipient_user_id);
            if (! $targetUser) {
                return [
                    'sent' => false,
                    'status' => 'failed',
                    'message' => 'Recipient user record no longer exists.',
                    'email_log' => $log,
                ];
            }

            $tempPassword = CodeGeneratorService::properPassword($targetUser->company?->company_name ?: $targetUser->name);
            $requiresPasswordSetup = ! in_array($targetUser->role?->name, [Role::TRAINER, Role::STUDENT], true);
            $targetUser->update([
                'password' => Hash::make($tempPassword),
                'must_change_password' => $requiresPasswordSetup,
            ]);

            $isOrganization = $targetUser->role?->name === Role::ORGANIZATION;
            $loginIdLabel = match ($targetUser->role?->name) {
                Role::ORGANIZATION => 'Organization ID',
                Role::TRAINER => 'Trainer ID',
                Role::STUDENT => 'Student ID',
                default => 'User ID',
            };
            $loginIdValue = $isOrganization
                ? ($targetUser->company?->organization_code ?? $targetUser->company?->vendor_code ?? $targetUser->user_code)
                : $targetUser->user_code;

            if ($requiresPasswordSetup) {
                $setupToken = Str::random(48);
                \Illuminate\Support\Facades\DB::table('password_reset_tokens')->updateOrInsert(
                    ['email' => $targetUser->email],
                    ['token' => Hash::make($setupToken), 'created_at' => now()]
                );
                $actionUrl = $frontendUrl . '/forgot-password?email=' . urlencode($targetUser->email) . '&token=' . urlencode($setupToken);
                $actionLabel = 'Set Password / Sign In';
                $instructionLine = "Use your {$loginIdLabel} ({$loginIdValue}) and the temporary password below to sign in, or set your permanent password using the secure setup link.";
                $highlightBox = "{$loginIdLabel}: {$loginIdValue}\nTemporary Password: {$tempPassword}\nSetup Link: {$actionUrl}";
            } else {
                $actionUrl = $frontendUrl . '/login';
                $actionLabel = 'Sign In to PCS LearnSphere';
                $instructionLine = "Use your {$loginIdLabel} ({$loginIdValue}) and the password below to sign in.";
                $highlightBox = "{$loginIdLabel}: {$loginIdValue}\nPassword: {$tempPassword}\nLogin URL: {$actionUrl}";
            }

            $mailable = new PlatformNotificationMail(
                mailSubject: $log->subject,
                recipientName: $targetUser->name,
                heading: $log->heading ?? 'Your PCS LearnSphere Credentials',
                lines: [
                    "Your account under {$targetUser->company?->company_name} is active on PCS LearnSphere.",
                    $instructionLine,
                ],
                actionLabel: $actionLabel,
                actionUrl: $actionUrl,
                highlightBox: $highlightBox
            );

            $result = self::send($targetUser->email, $mailable, $log->event_type, [
                'company_id' => $targetUser->company_id,
                'recipient_user_id' => $targetUser->id,
                'related_type' => $log->related_type,
                'related_id' => $log->related_id,
            ], $log);

            AuditLogService::record(
                'email.resent',
                "Resent {$log->event_type} email to {$targetUser->email} (status: {$result['status']}).",
                $actor?->id,
                $targetUser->company_id,
                EmailLog::class,
                $log->id
            );

            return $result;
        }

        $nonResendableTokenEvents = ['password_reset', 'forgot_password', 'verification_token'];
        $hasRedactedOrTokenUrl = is_string($log->action_url) && (
            str_contains($log->action_url, 'token=REDACTED')
            || preg_match('/[?&](?:token|reset_token|setup_token|verification_token)=/i', $log->action_url) === 1
        );
        if (in_array($log->event_type, $nonResendableTokenEvents, true) || $hasRedactedOrTokenUrl) {
            return [
                'sent' => false,
                'status' => 'failed',
                'message' => 'Password reset and verification links cannot be resent from email logs. Ask the user to request a new link.',
                'email_log' => $log,
            ];
        }

        $payload = $log->payload ?? [];
        $mailable = new PlatformNotificationMail(
            mailSubject: $log->subject,
            recipientName: $payload['recipient_name'] ?? ($log->recipient_name ?? 'Learner'),
            heading: $log->heading ?? $log->subject,
            lines: is_array($payload['lines'] ?? null) ? $payload['lines'] : ['Notification from PCS LearnSphere.'],
            actionLabel: $payload['action_label'] ?? ($log->action_url ? 'Open PCS LearnSphere' : null),
            actionUrl: $log->action_url,
            highlightBox: $payload['highlight_preview'] ?? null
        );

        $result = self::send($log->recipient_email, $mailable, $log->event_type, [
            'company_id' => $log->company_id,
            'recipient_user_id' => $log->recipient_user_id,
            'related_type' => $log->related_type,
            'related_id' => $log->related_id,
        ], $log);

        AuditLogService::record(
            'email.resent',
            "Resent {$log->event_type} email to {$log->recipient_email} (status: {$result['status']}).",
            $actor?->id,
            $log->company_id,
            EmailLog::class,
            $log->id
        );

        return $result;
    }

    /**
     * Safe non-secret mail diagnostics for admin dashboards/settings.
     */
    public static function diagnostics(): array
    {
        $mailer = (string) config('mail.default', 'log');
        $host = (string) config('mail.mailers.smtp.host', '');
        $port = config('mail.mailers.smtp.port');
        $username = (string) config('mail.mailers.smtp.username', '');
        $passwordSet = ! empty(config('mail.mailers.smtp.password'));
        $fromAddress = (string) config('mail.from.address', '');

        $smtpReady = $mailer !== 'log'
            && $mailer !== 'array'
            && ($mailer !== 'smtp' || (! empty($host) && $host !== '127.0.0.1' && ! empty($username) && $passwordSet));

        return [
            'mailer' => $mailer,
            'host' => $host,
            'port' => $port,
            'scheme' => config('mail.mailers.smtp.scheme'),
            'from_address' => $fromAddress,
            'from_name' => config('mail.from.name'),
            'username_configured' => ! empty($username) && $username !== 'null',
            'password_configured' => $passwordSet,
            'smtp_ready' => $smtpReady,
            'queue_connection' => (string) config('queue.default', 'sync'),
            'delivery_mode' => 'synchronous_with_audit_log',
            'warning' => $mailer === 'log'
                ? 'MAIL_MAILER is set to "log" in backend/.env. Configure SMTP settings (MAIL_MAILER=smtp, MAIL_HOST, MAIL_PORT, MAIL_USERNAME, MAIL_PASSWORD, MAIL_FROM_ADDRESS) to send real emails.'
                : (! $smtpReady ? 'SMTP mailer is selected, but host or credentials appear incomplete in backend/.env.' : null),
        ];
    }

    /**
     * Redact sensitive query-string tokens (reset, setup, verification) before persisting URLs in email_logs.
     */
    public static function sanitizeUrl(?string $url): ?string
    {
        if ($url === null || $url === '') {
            return $url;
        }

        return self::sanitizeInlineTokens($url);
    }

    /**
     * Redact passwords, verification tokens, and tokenized setup/reset links inside highlight previews.
     */
    public static function sanitizeHighlight(?string $highlight): ?string
    {
        if ($highlight === null || $highlight === '') {
            return $highlight;
        }

        $sanitized = preg_replace('/((?:Temporary\s+)?Password:\s*).+/i', '$1********', $highlight) ?? $highlight;
        $sanitized = preg_replace('/(Verification\s+Token:\s*\r?\n?)\S+/i', '$1[REDACTED]', $sanitized) ?? $sanitized;
        $sanitized = preg_replace('/((?:Reset|Setup|Verification)\s+(?:Token|Code):\s*)[^\r\n]+/i', '$1[REDACTED]', $sanitized) ?? $sanitized;

        return self::sanitizeInlineTokens($sanitized);
    }

    /**
     * Redact token query parameter values embedded in arbitrary text or URLs.
     */
    public static function sanitizeInlineTokens(string $text): string
    {
        return preg_replace(
            '/([?&](?:token|reset_token|setup_token|verification_token)=)[^&\s\r\n]+/i',
            '$1REDACTED',
            $text
        ) ?? $text;
    }

    private static function sanitizeError(string $message): string
    {
        $password = (string) config('mail.mailers.smtp.password', '');
        if ($password !== '' && str_contains($message, $password)) {
            $message = str_replace($password, '***', $message);
        }

        return Str::limit(self::sanitizeInlineTokens($message), 500);
    }
}
