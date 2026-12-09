<?php

namespace App\Console\Commands;

use App\Services\MeetingScheduleService;
use Illuminate\Console\Command;

class ProcessMeetingLinkSchedules extends Command
{
    protected $signature = 'lms:process-meeting-links {--horizon=30 : Rolling horizon in days for recurring batches}';

    protected $description = 'Extend recurring batch schedules and automatically activate/deactivate meeting links based on scheduled windows';

    public function handle(): int
    {
        $horizon = max(1, (int) $this->option('horizon'));
        $synced = MeetingScheduleService::extendRollingSchedules($horizon);
        $result = MeetingScheduleService::processDueJobs();

        $this->info("Synced {$synced} recurring session(s). Activated: {$result['activated']}, Deactivated: {$result['deactivated']}, Skipped: {$result['skipped']}.");

        return self::SUCCESS;
    }
}
