<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Make user_id, course_id, and company_id nullable so Super Admin can also generate manual/bulk certificates
        Schema::table('certificates', function (Blueprint $table) {
            $table->unsignedBigInteger('company_id')->nullable()->change();
            $table->unsignedBigInteger('user_id')->nullable()->change();
            $table->unsignedBigInteger('course_id')->nullable()->change();
        });

        Schema::table('certificates', function (Blueprint $table) {
            if (! Schema::hasColumn('certificates', 'display_sequence')) {
                $table->unsignedInteger('display_sequence')->nullable()->index()->after('certificate_number');
            }
            if (! Schema::hasColumn('certificates', 'recipient_name')) {
                $table->string('recipient_name')->nullable()->after('display_sequence');
            }
            if (! Schema::hasColumn('certificates', 'recipient_email')) {
                $table->string('recipient_email')->nullable()->index()->after('recipient_name');
            }
            if (! Schema::hasColumn('certificates', 'purpose_of_joining')) {
                $table->string('purpose_of_joining', 40)->default('Course')->index()->after('recipient_email');
            }
            if (! Schema::hasColumn('certificates', 'course_name')) {
                $table->string('course_name')->nullable()->after('purpose_of_joining');
            }
            if (! Schema::hasColumn('certificates', 'generation_source')) {
                $table->string('generation_source', 30)->default('auto')->index()->after('course_name');
            }
            if (! Schema::hasColumn('certificates', 'bulk_batch_id')) {
                $table->string('bulk_batch_id', 64)->nullable()->index()->after('generation_source');
            }
            if (! Schema::hasColumn('certificates', 'sent_to_student_at')) {
                $table->timestamp('sent_to_student_at')->nullable()->after('released_at');
            }
            if (! Schema::hasColumn('certificates', 'sent_by')) {
                $table->foreignId('sent_by')->nullable()->after('sent_to_student_at')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('certificates', 'sent_email_at')) {
                $table->timestamp('sent_email_at')->nullable()->after('sent_by');
            }
        });

        // Backfill existing certificate records safely
        $existing = DB::table('certificates')->get();
        foreach ($existing as $row) {
            $user = $row->user_id ? DB::table('users')->where('id', $row->user_id)->first() : null;
            $course = $row->course_id ? DB::table('courses')->where('id', $row->course_id)->first() : null;
            $seq = null;
            if (is_string($row->certificate_number) && preg_match('/^PCS(\d+)$/i', $row->certificate_number, $m)) {
                $seq = (int) $m[1];
            }

            DB::table('certificates')
                ->where('id', $row->id)
                ->update([
                    'display_sequence' => $row->display_sequence ?? $seq,
                    'recipient_name' => $row->recipient_name ?: ($user->name ?? 'Learner'),
                    'recipient_email' => $row->recipient_email ?: ($user->email ?? null),
                    'purpose_of_joining' => $row->purpose_of_joining ?: ($user->purpose_of_joining ?? 'Course'),
                    'course_name' => $row->course_name ?: ($course->title ?? 'Course'),
                    'generation_source' => $row->generation_source ?: 'auto',
                ]);
        }
    }

    public function down(): void
    {
        Schema::table('certificates', function (Blueprint $table) {
            if (Schema::hasColumn('certificates', 'sent_by')) {
                $table->dropConstrainedForeignId('sent_by');
            }
            foreach ([
                'sent_email_at',
                'sent_to_student_at',
                'bulk_batch_id',
                'generation_source',
                'course_name',
                'purpose_of_joining',
                'recipient_email',
                'recipient_name',
                'display_sequence',
            ] as $col) {
                if (Schema::hasColumn('certificates', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
