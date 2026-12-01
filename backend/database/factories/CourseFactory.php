<?php

namespace Database\Factories;

use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Course>
 */
class CourseFactory extends Factory
{
    protected $model = Course::class;

    public function definition(): array
    {
        $title = fake()->sentence(4);

        return [
            'company_id' => Company::factory(),
            'category_id' => fn () => CourseCategory::firstOrCreate(
                ['slug' => 'software-engineering'],
                ['name' => 'Software Engineering', 'is_active' => true]
            )->id,
            'instructor_id' => User::factory(),
            'title' => $title,
            'slug' => Str::slug($title) . '-' . Str::random(5),
            'description' => fake()->paragraph(3),
            'duration' => '18 Hours',
            'price' => fake()->randomElement([0, 2999, 4999, 7999]),
            'skill_level' => fake()->randomElement(['beginner', 'intermediate', 'advanced']),
            'status' => 'published',
            'is_public' => true,
        ];
    }
}
