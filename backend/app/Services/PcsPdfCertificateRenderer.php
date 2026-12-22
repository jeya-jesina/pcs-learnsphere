<?php

namespace App\Services;

use App\Models\Certificate;

class PcsPdfCertificateRenderer
{
    private const PAGE_W = 842.0; // A4 Landscape width (pt)
    private const PAGE_H = 595.0; // A4 Landscape height (pt)

    /**
     * Render a sharp geometric blue & white A4 landscape PCS Certificate of Completion PDF
     * matching the uploaded reference design, with cursive italic typography, side triangle
     * clusters, PCS circular emblem watermark, and all preserved PCS content.
     */
    public static function render(Certificate $certificate): string
    {
        $certificate->loadMissing(['user', 'course.category:id,name', 'company', 'batch']);

        $recipientName = trim((string) ($certificate->recipient_name ?: $certificate->user?->name ?: 'Learner'));
        $rawPurpose = trim((string) ($certificate->purpose_of_joining ?: $certificate->user?->purpose_of_joining ?: 'Course'));
        $purpose = in_array(ucfirst(strtolower($rawPurpose)), Certificate::PURPOSES, true)
            ? ucfirst(strtolower($rawPurpose))
            : 'Course';

        $categoryName = $certificate->course?->category?->name;
        $storedCourseName = trim((string) ($certificate->course_name ?? ''));
        $courseName = trim((string) (
            ($categoryName && ($storedCourseName === '' || $storedCourseName === trim((string) $certificate->course?->title)))
                ? $categoryName
                : ($storedCourseName ?: $categoryName ?: $certificate->course?->title ?: 'Training Program')
        ));

        $certDisplayNo = $certificate->display_certificate_no;
        $fromDate = $certificate->start_date?->format('d M Y')
            ?? $certificate->batch?->start_date?->format('d M Y')
            ?? '—';
        $toDate = $certificate->end_date?->format('d M Y')
            ?? $certificate->completion_date?->format('d M Y')
            ?? ($certificate->issued_at ?? now())->format('d M Y');
        $issueDate = ($certificate->issued_at ?? now())->format('d M Y');
        $isRevoked = strtolower((string) $certificate->status) === 'revoked';

        $logoJpegData = self::loadLogoJpeg(base_path('resources/assets/pcs-icon.png'), 240, 1.0);
        $watermarkJpegData = self::loadLogoJpeg(base_path('resources/assets/pcs-icon.png'), 360, 0.06);

        $cx = self::PAGE_W / 2.0; // 421.0
        $s = [];

        // 1. Low-poly ice-blue geometric faceted background
        $s[] = '0.953 0.969 0.992 rg'; // #F3F7FD
        $s[] = '0 0 842 595 re f';

        $facets = [
            [[0, 595], [240, 595], [130, 475], '0.890 0.929 0.976'],
            [[240, 595], [480, 595], [370, 465], '0.863 0.910 0.969'],
            [[480, 595], [680, 595], [590, 485], '0.922 0.949 0.988'],
            [[680, 595], [842, 595], [842, 435], '0.863 0.914 0.973'],
            [[660, 475], [842, 435], [760, 305], '0.910 0.945 0.988'],
            [[0, 475], [130, 475], [0, 255], '0.898 0.937 0.984'],
            [[0, 255], [160, 135], [0, 0], '0.863 0.910 0.973'],
            [[0, 0], [160, 135], [280, 0], '0.910 0.945 0.988'],
            [[280, 0], [450, 105], [560, 0], '0.863 0.910 0.969'],
            [[560, 0], [720, 135], [842, 0], '0.890 0.929 0.976'],
            [[720, 135], [842, 295], [842, 0], '0.859 0.906 0.969'],
        ];
        foreach ($facets as [$p1, $p2, $p3, $rgb]) {
            $s[] = $rgb . ' rg';
            $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l h f', $p1[0], $p1[1], $p2[0], $p2[1], $p3[0], $p3[1]);
        }

        // 2. Bold Angled Deep Navy Corner L-Blocks (#060E4E)
        $s[] = '0.024 0.055 0.306 rg';
        // Top-Left corner block
        $s[] = '0 595 m 412 595 l 362 548 l 50 548 l 50 396 l 0 338 l h f';
        // Bottom-Right corner block
        $s[] = '842 0 m 430 0 l 480 47 l 792 47 l 792 199 l 842 257 l h f';

        // 3. Floating Pure White Inner Card Canvas
        $s[] = '0.992 0.996 1.000 rg';
        $s[] = '52 44.5 738 506 re f';

        // Subtle floating rounded-square wireframe outlines (reference texture)
        $s[] = '0.576 0.773 0.992 RG'; // #93C5FD
        $s[] = '1.6 w';
        $s[] = self::roundRectPath(354, 384, 66, 66, 11) . ' S';
        $s[] = self::roundRectPath(590, 350, 82, 82, 13) . ' S';
        $s[] = self::roundRectPath(204, 174, 58, 58, 10) . ' S';
        $s[] = self::roundRectPath(286, 102, 66, 66, 11) . ' S';
        $s[] = self::roundRectPath(488, 146, 78, 78, 13) . ' S';

        // 4. Centered Circular PCS Emblem Watermark
        if ($watermarkJpegData !== null) {
            $s[] = sprintf('q 280 0 0 280 %.1f 156 cm /ImWatermark Do Q', $cx - 140);
        }

        // 5. Left & Right Geometric Triangle Clusters
        // Left cluster (pointing right)
        $s[] = '0.024 0.055 0.306 rg'; // deep navy
        $s[] = '67 328 m 114 297 l 67 266 l h f';
        $s[] = '0.231 0.541 0.769 rg'; // sky blue #3B8AC4
        $s[] = '30 293 m 65 312 l 65 274 l h f';
        $s[] = '0.055 0.173 0.459 rg'; // royal blue #0E2C75
        $s[] = '85 327 m 121 341 l 114 307 l h f';
        $s[] = '0.294 0.576 0.776 rg'; // ice-blue #4B93C6
        $s[] = '79 266 m 113 284 l 111 250 l h f';

        // Right cluster (mirror pointing left)
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = '775 328 m 728 297 l 775 266 l h f';
        $s[] = '0.231 0.541 0.769 rg';
        $s[] = '812 293 m 777 312 l 777 274 l h f';
        $s[] = '0.055 0.173 0.459 rg';
        $s[] = '757 327 m 721 341 l 728 307 l h f';
        $s[] = '0.294 0.576 0.776 rg';
        $s[] = '763 266 m 729 284 l 731 250 l h f';

        // 6. Top Row: PCS Logo (top-left) & Certificate No (top-right)
        $brandTitle = 'PCS SOFTWARE SOLUTIONS';
        $brandSub = 'Progress. Connect. Succeed.';
        $logoSize = 31.0;
        $brandStartX = 76.0;
        if ($logoJpegData !== null) {
            $s[] = sprintf('q %.1f 0 0 %.1f %.1f 496 cm /ImLogo Do Q', $logoSize, $logoSize, $brandStartX);
        } else {
            $s[] = '0.024 0.055 0.306 rg';
            $s[] = self::circlePath($brandStartX + 15.5, 511.5, 14.5) . ' f';
            $s[] = '1 1 1 rg BT /F2 8.2 Tf ' . self::centerAt($brandStartX + 15.5, 'PCS', 8.2, true) . ' 508.5 Td (PCS) Tj ET';
        }
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F2 10.6 Tf 0.7 Tc ' . sprintf('%.2f', $brandStartX + $logoSize + 8) . ' 513 Td (' . $brandTitle . ') Tj 0 Tc ET';
        $s[] = '0.118 0.337 0.627 rg';
        $s[] = 'BT /F2 6.5 Tf 0.35 Tc ' . sprintf('%.2f', $brandStartX + $logoSize + 8.5) . ' 502 Td (' . $brandSub . ') Tj 0 Tc ET';

        // Top-Right Certificate No Pill
        $certLine = 'Certificate No: ' . $certDisplayNo;
        $pillW = max(136.0, self::estimateWidth($certLine, 8.2, true) + 26.0);
        $pillX = 766.0 - $pillW;
        $s[] = '0.937 0.965 1.000 rg';
        $s[] = self::roundRectPath($pillX, 502, $pillW, 18, 9) . ' f';
        $s[] = '0.749 0.859 0.996 RG';
        $s[] = '0.8 w';
        $s[] = self::roundRectPath($pillX, 502, $pillW, 18, 9) . ' S';
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F2 8.2 Tf ' . self::centerAt($pillX + ($pillW / 2.0), $certLine, 8.2, true) . ' 508 Td (' . self::esc($certLine) . ') Tj ET';

        // 7. Title Block: bold deep navy CERTIFICATE + royal blue OF COMPLETION
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F2 40 Tf 2.6 Tc ' . self::centerAt($cx, 'CERTIFICATE', 40, true, false, 2.6) . ' 440 Td (CERTIFICATE) Tj 0 Tc ET';
        $s[] = '0.118 0.337 0.627 rg';
        $s[] = 'BT /F2 12 Tf 3.2 Tc ' . self::centerAt($cx, 'OF COMPLETION', 12, true, false, 3.2) . ' 419 Td (OF COMPLETION) Tj 0 Tc ET';

        // Presentation heading
        $s[] = '0.059 0.090 0.165 rg';
        $presText = 'THIS CERTIFICATE IS PROUDLY PRESENTED TO';
        $s[] = 'BT /F2 11.4 Tf 1.5 Tc ' . self::centerAt($cx, $presText, 11.4, true, false, 1.5) . ' 388 Td (' . $presText . ') Tj 0 Tc ET';

        // 8. Large Graceful Cursive Recipient Name (Times-BoldItalic for crisp classic cursive feel in PDF)
        $nameFontSize = 42;
        if (strlen($recipientName) > 24) {
            $nameFontSize = 33;
        }
        if (strlen($recipientName) > 34) {
            $nameFontSize = 25;
        }
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F4 ' . $nameFontSize . ' Tf ' . self::centerAt($cx, $recipientName, $nameFontSize, true, true) . ' 311 Td (' . self::esc($recipientName) . ') Tj ET';
        // Crisp bold navy underline beneath name
        $s[] = '0.024 0.055 0.306 RG';
        $s[] = '1.5 w';
        $s[] = sprintf('%.1f 301 m %.1f 301 l S', $cx - 235, $cx + 235);

        // 9. "for successfully completing the"
        $s[] = '0.200 0.255 0.333 rg';
        $subText = 'for successfully completing the';
        $s[] = 'BT /F1 10.8 Tf ' . self::centerAt($cx, $subText, 10.8, false) . ' 277 Td (' . self::esc($subText) . ') Tj ET';

        // 10. Purpose Checkbox Pills (INTERNSHIP / COURSE / PROJECT)
        $purposes = ['Internship', 'Course', 'Project'];
        $boxW = 110.0;
        $boxH = 23.0;
        $gap = 16.0;
        $totalW = count($purposes) * $boxW + (count($purposes) - 1) * $gap;
        $startX = $cx - ($totalW / 2.0);
        $boxY = 244.0;

        foreach ($purposes as $idx => $label) {
            $bx = $startX + $idx * ($boxW + $gap);
            $isActive = strcasecmp($purpose, $label) === 0;

            if ($isActive) {
                $s[] = '0.024 0.055 0.306 rg';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' f';
                $s[] = '1 1 1 rg';
                $s[] = self::roundRectPath($bx + 9, $boxY + 5.5, 12, 12, 2.5) . ' f';
                $s[] = '0.024 0.055 0.306 RG';
                $s[] = '1.7 w';
                $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l S', $bx + 11.7, $boxY + 11.5, $bx + 14.1, $boxY + 8.8, $bx + 18.4, $boxY + 14.2);
                $s[] = '1 1 1 rg';
            } else {
                $s[] = '1 1 1 rg';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' f';
                $s[] = '0.796 0.835 0.882 RG';
                $s[] = '0.85 w';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' S';
                $s[] = '0.580 0.639 0.722 RG';
                $s[] = '0.95 w';
                $s[] = self::roundRectPath($bx + 9, $boxY + 5.5, 12, 12, 2.5) . ' S';
                $s[] = '0.278 0.333 0.412 rg';
            }
            $upper = strtoupper($label);
            $s[] = 'BT /F2 9 Tf 0.6 Tc ' . ($bx + 27) . ' ' . ($boxY + 8.3) . ' Td (' . $upper . ') Tj 0 Tc ET';
        }

        // 11. Course Name & Dates
        $courseFontSize = 14.8;
        if (strlen($courseName) > 42) {
            $courseFontSize = 12.2;
        }
        $onLine = 'ON  ' . strtoupper($courseName);
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F2 ' . $courseFontSize . ' Tf 0.8 Tc ' . self::centerAt($cx, $onLine, $courseFontSize, true, false, 0.8) . ' 216 Td (' . self::esc($onLine) . ') Tj 0 Tc ET';

        $dateLine = 'from ' . $fromDate . ' to ' . $toDate;
        $s[] = '0.200 0.255 0.333 rg';
        $s[] = 'BT /F2 10.4 Tf ' . self::centerAt($cx, $dateLine, 10.4, true) . ' 195 Td (' . self::esc($dateLine) . ') Tj ET';

        // 12. Verbatim Closing Statement
        $line1 = 'During the session the performance of the candidate was found to be good.';
        $line2 = 'We congratulate them on this accomplishment and wish them continued success in their future endeavors.';
        $s[] = '0.278 0.333 0.412 rg';
        $s[] = 'BT /F1 9.2 Tf ' . self::centerAt($cx, $line1, 9.2, false) . ' 171 Td (' . self::esc($line1) . ') Tj ET';
        $s[] = 'BT /F1 9.2 Tf ' . self::centerAt($cx, $line2, 9.2, false) . ' 157 Td (' . self::esc($line2) . ') Tj ET';

        // 13. Dual Bottom Signature Row (matching reference layout!)
        // Left: Date Of Issue
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F4 16 Tf ' . self::centerAt(242, $issueDate, 16, true, true) . ' 118 Td (' . self::esc($issueDate) . ') Tj ET';
        $s[] = '0.024 0.055 0.306 RG';
        $s[] = '1.0 w';
        $s[] = '150 110 m 334 110 l S';
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F2 9.5 Tf ' . self::centerAt(242, 'Date Of Issue', 9.5, true) . ' 95 Td (Date Of Issue) Tj ET';

        // Right: Authorized Signatory (blank space above line for seal & signature)
        $s[] = '0.024 0.055 0.306 RG';
        $s[] = '1.0 w';
        $s[] = '508 110 m 692 110 l S';
        $s[] = '0.024 0.055 0.306 rg';
        $s[] = 'BT /F2 9.5 Tf ' . self::centerAt(600, 'Authorized Signatory', 9.5, true) . ' 95 Td (Authorized Signatory) Tj ET';

        // 14. Subtle Contact Strip at bottom of white card
        $contactLine = 'Surandai   |   contact@pcstech.in   |   www.pcstech.in   |   /pcstechsurandai';
        $s[] = '0.278 0.333 0.412 rg';
        $s[] = 'BT /F1 7.8 Tf 0.2 Tc ' . self::centerAt($cx, $contactLine, 7.8, false, false, 0.2) . ' 60 Td (' . self::esc($contactLine) . ') Tj 0 Tc ET';

        // Optional Revoked Stamp
        if ($isRevoked) {
            $s[] = '0.882 0.114 0.282 RG';
            $s[] = '3 w';
            $s[] = sprintf('%.1f 268 206 54 re S', $cx - 103);
            $s[] = '0.882 0.114 0.282 rg';
            $s[] = 'BT /F2 30 Tf ' . self::centerAt($cx, 'REVOKED', 30, true) . ' 284 Td (REVOKED) Tj ET';
        }

        $contentStream = implode("\n", $s);

        return self::assemblePdf($contentStream, $logoJpegData, $watermarkJpegData);
    }

    /**
     * @param  array{data: string, width: int, height: int}|null  $logoJpeg
     * @param  array{data: string, width: int, height: int}|null  $watermarkJpeg
     */
    private static function assemblePdf(string $contentStream, ?array $logoJpeg, ?array $watermarkJpeg = null): string
    {
        $objects = [];
        $objects[1] = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
        $objects[2] = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";

        $xObjEntries = [];
        if ($logoJpeg) {
            $xObjEntries[] = '/ImLogo 8 0 R';
        }
        if ($watermarkJpeg) {
            $xObjEntries[] = '/ImWatermark 10 0 R';
        }
        $xObjects = ! empty($xObjEntries) ? ' /XObject << ' . implode(' ', $xObjEntries) . ' >>' : '';
        $objects[3] = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >>{$xObjects} >> /Contents 9 0 R >>\nendobj\n";
        $objects[4] = "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";
        $objects[5] = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n";
        $objects[6] = "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n";
        $objects[7] = "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-BoldItalic >>\nendobj\n";

        if ($logoJpeg) {
            $objects[8] = "8 0 obj\n<< /Type /XObject /Subtype /Image /Width {$logoJpeg['width']} /Height {$logoJpeg['height']} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " . strlen($logoJpeg['data']) . " >>\nstream\n" . $logoJpeg['data'] . "\nendstream\nendobj\n";
        } else {
            $objects[8] = "8 0 obj\n<< >>\nendobj\n";
        }

        $objects[9] = "9 0 obj\n<< /Length " . strlen($contentStream) . " >>\nstream\n" . $contentStream . "\nendstream\nendobj\n";

        if ($watermarkJpeg) {
            $objects[10] = "10 0 obj\n<< /Type /XObject /Subtype /Image /Width {$watermarkJpeg['width']} /Height {$watermarkJpeg['height']} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " . strlen($watermarkJpeg['data']) . " >>\nstream\n" . $watermarkJpeg['data'] . "\nendstream\nendobj\n";
        }

        $pdf = "%PDF-1.4\n";
        $offsets = [0];
        foreach ($objects as $num => $obj) {
            $offsets[$num] = strlen($pdf);
            $pdf .= $obj;
        }
        $xrefPos = strlen($pdf);
        $pdf .= 'xref' . "\n" . '0 ' . (count($objects) + 1) . "\n";
        $pdf .= "0000000000 65535 f \n";
        for ($i = 1; $i <= count($objects); $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }
        $pdf .= "trailer\n<< /Size " . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n{$xrefPos}\n%%EOF";

        return $pdf;
    }

    /**
     * @return array{data: string, width: int, height: int}|null
     */
    private static function loadLogoJpeg(string $path, int $targetSize = 240, float $opacity = 1.0): ?array
    {
        if (! is_file($path) || ! function_exists('imagecreatefrompng') || ! function_exists('imagejpeg')) {
            return null;
        }

        try {
            $src = @imagecreatefrompng($path);
            if (! $src) {
                return null;
            }
            $srcW = imagesx($src);
            $srcH = imagesy($src);

            $canvas = imagecreatetruecolor($targetSize, $targetSize);
            $white = imagecolorallocate($canvas, 255, 255, 255);
            imagefill($canvas, 0, 0, $white);
            imagealphablending($canvas, true);

            $scale = min($targetSize / max(1, $srcW), $targetSize / max(1, $srcH));
            $dstW = (int) round($srcW * $scale);
            $dstH = (int) round($srcH * $scale);
            $dstX = (int) round(($targetSize - $dstW) / 2);
            $dstY = (int) round(($targetSize - $dstH) / 2);

            imagecopyresampled($canvas, $src, $dstX, $dstY, 0, 0, $dstW, $dstH, $srcW, $srcH);

            if ($opacity < 0.999) {
                $clamped = max(0.01, min(1.0, $opacity));
                $whiteOverlay = imagecreatetruecolor($targetSize, $targetSize);
                $ow = imagecolorallocate($whiteOverlay, 255, 255, 255);
                imagefill($whiteOverlay, 0, 0, $ow);
                $pct = (int) round((1.0 - $clamped) * 100);
                imagecopymerge($canvas, $whiteOverlay, 0, 0, 0, 0, $targetSize, $targetSize, $pct);
                imagedestroy($whiteOverlay);
            }

            ob_start();
            imagejpeg($canvas, null, 92);
            $jpegBytes = ob_get_clean();

            imagedestroy($src);
            imagedestroy($canvas);

            if (! $jpegBytes) {
                return null;
            }

            return [
                'data' => $jpegBytes,
                'width' => $targetSize,
                'height' => $targetSize,
            ];
        } catch (\Throwable) {
            return null;
        }
    }

    private static function esc(string $text): string
    {
        $ascii = preg_replace('/[^\x20-\x7E]/', ' ', $text) ?? '';

        return str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $ascii);
    }

    private static function estimateWidth(string $text, float $fontSize, bool $bold = false, bool $serif = false, float $charSpace = 0.0): float
    {
        $sum = 0.0;
        $len = strlen($text);
        for ($i = 0; $i < $len; $i++) {
            $ch = $text[$i];
            if ($ch === ' ') {
                $sum += 0.28;
            } elseif (str_contains('iljI.,:;\'|!', $ch)) {
                $sum += 0.27;
            } elseif (str_contains('ftrJ()', $ch)) {
                $sum += 0.36;
            } elseif (str_contains('MWm@%', $ch)) {
                $sum += $bold ? 0.88 : 0.82;
            } elseif (ctype_upper($ch)) {
                $sum += $serif ? ($bold ? 0.69 : 0.64) : ($bold ? 0.67 : 0.62);
            } else {
                $sum += $serif ? ($bold ? 0.51 : 0.48) : ($bold ? 0.55 : 0.50);
            }
        }

        return ($sum * $fontSize) + ($charSpace * max(0, $len - 1));
    }

    private static function centerAt(float $centerX, string $text, float $fontSize, bool $bold = false, bool $serif = false, float $charSpace = 0.0): string
    {
        $w = self::estimateWidth($text, $fontSize, $bold, $serif, $charSpace);

        return number_format($centerX - ($w / 2.0), 2, '.', '');
    }

    private static function roundRectPath(float $x, float $y, float $w, float $h, float $r): string
    {
        $k = 0.5522847498;
        $kr = $r * $k;

        return sprintf(
            '%.2f %.2f m %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c h',
            $x + $r, $y,
            $x + $w - $r, $y,
            $x + $w - $r + $kr, $y, $x + $w, $y + $r - $kr, $x + $w, $y + $r,
            $x + $w, $y + $h - $r,
            $x + $w, $y + $h - $r + $kr, $x + $w - $r + $kr, $y + $h, $x + $w - $r, $y + $h,
            $x + $r, $y + $h,
            $x + $r - $kr, $y + $h, $x, $y + $h - $r + $kr, $x, $y + $h - $r,
            $x, $y + $r,
            $x, $y + $r - $kr, $x + $r - $kr, $y, $x + $r, $y
        );
    }

    private static function circlePath(float $cx, float $cy, float $r): string
    {
        $k = 0.5522847498 * $r;

        return sprintf(
            '%.2f %.2f m %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f %.2f %.2f %.2f %.2f c h',
            $cx + $r, $cy,
            $cx + $r, $cy + $k, $cx + $k, $cy + $r, $cx, $cy + $r,
            $cx - $k, $cy + $r, $cx - $r, $cy + $k, $cx - $r, $cy,
            $cx - $r, $cy - $k, $cx - $k, $cy - $r, $cx, $cy - $r,
            $cx + $k, $cy - $r, $cx + $r, $cy - $k, $cx + $r, $cy
        );
    }
}
