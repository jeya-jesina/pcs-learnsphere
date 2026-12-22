<?php

namespace App\Mail;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class PlatformNotificationMail extends Mailable
{
    use SerializesModels;

    public function __construct(
        public string $mailSubject,
        public string $recipientName,
        public string $heading,
        public array $lines,
        public ?string $actionLabel = null,
        public ?string $actionUrl = null,
        public ?string $highlightBox = null,
        public ?string $attachmentPath = null,
        public ?string $attachmentName = null,
        public string $attachmentMime = 'application/pdf'
    ) {
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->mailSubject,
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.platform-notification',
        );
    }

    /**
     * @return array<int, Attachment>
     */
    public function attachments(): array
    {
        if (! $this->attachmentPath || ! is_file($this->attachmentPath)) {
            return [];
        }

        $attachment = Attachment::fromPath($this->attachmentPath)
            ->withMime($this->attachmentMime);

        if ($this->attachmentName) {
            $attachment = $attachment->as($this->attachmentName);
        }

        return [$attachment];
    }
}
