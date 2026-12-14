<?php

namespace Database\Factories;

use App\Models\Company;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Company>
 */
class CompanyFactory extends Factory
{
    protected $model = Company::class;

    public function definition(): array
    {
        return [
            'company_name' => fake()->company(),
            'company_email' => fake()->unique()->companyEmail(),
            'company_type' => 'organization',
            'subscription_status' => 'active',
            'subscription_expiry' => now()->addYear(),
            'status' => 'active',
            'contact_person' => fake()->name(),
            'phone' => fake()->phoneNumber(),
            'address' => fake()->address(),
            'brand_color' => '#2638A8',
        ];
    }
}
