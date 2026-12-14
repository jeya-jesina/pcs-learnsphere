<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable;

    public const PURPOSES_OF_JOINING = ['Internship', 'Project', 'Course'];

    protected $fillable = [
        'user_code',
        'company_id',
        'management_type',
        'institution_id',
        'role_id',
        'name',
        'email',
        'phone',
        'college_name',
        'degree',
        'purpose_of_joining',
        'course_id',
        'avatar',
        'job_title',
        'employment_type',
        'resume_path',
        'resume_name',
        'aadhaar_card_path',
        'aadhaar_card_name',
        'pan_card_path',
        'pan_card_name',
        'course_certificate_path',
        'course_certificate_name',
        'bio',
        'expertise',
        'availability_notes',
        'timezone',
        'email_verified_at',
        'password',
        'status',
        'trainer_allocated_at',
        'must_change_password',
        'last_login_at',
        'notification_preferences',
    ];

    /**
     * Shared validation rules for student profile fields across Super Admin and Organization controllers.
     *
     * @return array<string, array<int, mixed>>
     */
    public static function studentFieldValidationRules(bool $required, bool $requireCourse = false): array
    {
        $presence = $required ? 'required' : 'nullable';
        $coursePresence = ($required && $requireCourse) ? 'required' : 'nullable';

        return [
            'phone' => [$presence, 'string', 'max:40', 'regex:/^(?=(?:.*\d){10,15})[0-9+\-\s()]+$/'],
            'college_name' => [$presence, 'string', 'max:255'],
            'degree' => [$presence, 'string', 'max:120'],
            'purpose_of_joining' => [$presence, \Illuminate\Validation\Rule::in(self::PURPOSES_OF_JOINING)],
            'course_id' => [$coursePresence, 'integer', 'exists:courses,id'],
        ];
    }

    /**
     * Shared validation messages for student profile fields.
     *
     * @return array<string, string>
     */
    public static function studentFieldValidationMessages(): array
    {
        return [
            'phone.required' => 'Phone number is required.',
            'phone.regex' => 'Please enter a valid phone number containing 10 to 15 digits.',
            'college_name.required' => 'College name is required.',
            'degree.required' => 'Degree is required.',
            'purpose_of_joining.required' => 'Purpose of joining is required.',
            'purpose_of_joining.in' => 'Purpose of joining must be Internship, Project, or Course.',
            'course_id.required' => 'Course details selection is required.',
            'course_id.exists' => 'Selected course does not exist.',
        ];
    }

    protected $hidden = [
        'password',
        'remember_token',
        'resume_path',
        'aadhaar_card_path',
        'pan_card_path',
        'course_certificate_path',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'must_change_password' => 'boolean',
            'last_login_at' => 'datetime',
            'trainer_allocated_at' => 'datetime',
            'notification_preferences' => 'array',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function institution(): BelongsTo
    {
        return $this->belongsTo(Institution::class);
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class);
    }

    public function instructedCourses(): HasMany
    {
        return $this->hasMany(Course::class, 'instructor_id');
    }

    public function taughtCourses(): \Illuminate\Database\Eloquent\Relations\BelongsToMany
    {
        return $this->belongsToMany(Course::class, 'course_trainers', 'trainer_id', 'course_id')
            ->withPivot(['role_type', 'assigned_by'])
            ->withTimestamps();
    }

    public function trainerBatches(): \Illuminate\Database\Eloquent\Relations\BelongsToMany
    {
        return $this->belongsToMany(Batch::class, 'batch_trainers', 'trainer_id', 'batch_id')
            ->withPivot(['is_primary', 'assigned_by'])
            ->withTimestamps();
    }

    public function enrollments(): HasMany
    {
        return $this->hasMany(Enrollment::class);
    }

    public function trainerAvailabilities(): HasMany
    {
        return $this->hasMany(TrainerAvailability::class, 'trainer_id');
    }

    public function trainerAssignments(): HasMany
    {
        return $this->hasMany(TrainerAssignment::class, 'trainer_id');
    }

    public function certificates(): HasMany
    {
        return $this->hasMany(Certificate::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function appNotifications(): HasMany
    {
        return $this->hasMany(Notification::class);
    }

    public function hasRole(string ...$roles): bool
    {
        $roleName = $this->role?->name;
        return $roleName !== null && in_array($roleName, $roles, true);
    }

    public function isSuperAdmin(): bool
    {
        return $this->hasRole(Role::SUPER_ADMIN);
    }

    public function isOrganization(): bool
    {
        return $this->hasRole(Role::ORGANIZATION);
    }

    public function isTrainer(): bool
    {
        return $this->hasRole(Role::TRAINER);
    }

    public function isTrainerAllocated(): bool
    {
        return $this->trainer_allocated_at !== null || $this->status === 'active';
    }

    public function isStudent(): bool
    {
        return $this->hasRole(Role::STUDENT);
    }
}
