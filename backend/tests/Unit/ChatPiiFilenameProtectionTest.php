<?php

namespace Tests\Unit;

use App\Services\ChatPiiProtectionService;
use PHPUnit\Framework\TestCase;

class ChatPiiFilenameProtectionTest extends TestCase
{
    public function test_blocks_filenames_containing_pii(): void
    {
        $blocked = [
            '9876543210.pdf',
            'call_9876543210_notes.pdf',
            'contact_98765_43210.docx',
            'my-number-98765-43210.txt',
            'john.doe@gmail.com.pdf',
            'john_at_gmail_dot_com.txt',
            'whatsapp_me_now.png',
            'insta_id_rahul_k.jpg',
            'flat_12_gandhi_street_600001.pdf',
            'pin_code_600001.pdf',
            'call_98765432.pdf',
            'wa.me_link.txt',
        ];

        foreach ($blocked as $filename) {
            $this->assertTrue(
                ChatPiiProtectionService::containsFilenamePii($filename),
                "Expected filename to be blocked for PII: {$filename}"
            );
        }
    }

    public function test_allows_valid_educational_filenames(): void
    {
        $allowed = [
            'Day-1-Topic-Summary.txt',
            'Python_Loops_Notes_2026.pdf',
            'React_Hooks_Guide_v2.docx',
            'Lecture_01_2026-12-22.pdf',
            'Screenshot_2026_12_22_10_30_00.png',
            'IMG_20261222_103000.jpg',
            'assignment_1_solution.py',
            'module_3_slides.pptx',
            'address_resolution_protocol_arp.pdf',
            null,
            '',
        ];

        foreach ($allowed as $filename) {
            $this->assertFalse(
                ChatPiiProtectionService::containsFilenamePii($filename),
                'Expected valid filename to be allowed: ' . var_export($filename, true)
            );
        }
    }
}
