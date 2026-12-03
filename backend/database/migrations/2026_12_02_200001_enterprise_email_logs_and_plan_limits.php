<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('email_logs')) {
            Schema::create('email_logs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->foreignId('recipient_user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('recipient_email')->index();
                $table->string('recipient_name')->nullable();
                $table->string('event_type', 60)->index();
                $table->string('subject');
                $table->string('heading')->nullable();
                $table->json('payload')->nullable();
                $table->string('action_url', 500)->nullable();
                $table->string('status', 30)->default('queued')->index(); // sent, failed, queued, logged_only
                $table->string('mailer', 30)->nullable();
                $table->text('error_message')->nullable();
                $table->unsignedInteger('attempts')->default(1);
                $table->string('related_type')->nullable();
                $table->unsignedBigInteger('related_id')->nullable();
                $table->timestamp('sent_at')->nullable();
                $table->timestamp('last_attempt_at')->nullable();
                $table->timestamps();

                $table->index(['company_id', 'status']);
                $table->index(['event_type', 'status']);
                $table->index(['related_type', 'related_id']);
            });
        }

        Schema::table('subscription_plans', function (Blueprint $table) {
            if (! Schema::hasColumn('subscription_plans', 'max_batches')) {
                $table->unsignedInteger('max_batches')->default(10)->after('max_courses');
            }
            if (! Schema::hasColumn('subscription_plans', 'max_admins')) {
                $table->unsignedInteger('max_admins')->default(2)->after('max_batches');
            }
            if (! Schema::hasColumn('subscription_plans', 'enforce_expiry_lock')) {
                $table->boolean('enforce_expiry_lock')->default(true)->after('is_active');
            }
        });

        Schema::table('vendor_subscriptions', function (Blueprint $table) {
            if (! Schema::hasColumn('vendor_subscriptions', 'assigned_by')) {
                $table->foreignId('assigned_by')->nullable()->after('payment_reference')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('vendor_subscriptions', 'expiry_notified_at')) {
                $table->timestamp('expiry_notified_at')->nullable()->after('assigned_by');
            }
            if (! Schema::hasColumn('vendor_subscriptions', 'notes')) {
                $table->text('notes')->nullable()->after('expiry_notified_at');
            }
        });

        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'availability_notes')) {
                $table->text('availability_notes')->nullable()->after('expertise');
            }
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_logs');
    }
};
