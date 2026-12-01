# PCS LearnSphere — Multi-Company Learning Management System

Enterprise Multi-Tenant LMS built for **Pavitha Consultancy Services (PCS)** with React + Vite + Tailwind CSS + Framer Motion on the frontend and PHP Laravel 12 + Sanctum + MySQL on the backend.

## Project Structure

- `frontend/` — React.js (Vite), Tailwind CSS, React Router DOM, Axios, Framer Motion, Recharts, React Hot Toast, Lucide Icons
- `backend/` — PHP Laravel 12 REST API, Sanctum Authentication, Role & Multi-Tenant Authorization, Migrations & Seeders

## Database Setup (MySQL + phpMyAdmin)

1. Open **phpMyAdmin** and create a database named `pcs_learnsphere` (collation `utf8mb4_unicode_ci`).
2. Update `backend/.env` with your MySQL credentials (`DB_USERNAME`, `DB_PASSWORD`, `DB_PORT`).
3. Run migrations and seeders:

```bash
cd backend
php artisan migrate --seed
```

## Running Locally

### Backend API
```bash
cd backend
php artisan serve
```
Runs on `http://127.0.0.1:8000`.

### Frontend Web App
```bash
cd frontend
npm run dev
```
Runs on `http://localhost:5173` (configured with `VITE_API_URL=http://127.0.0.1:8000/api` in `frontend/.env`).

## PCS Brand Logo Replacement

No raster PCS logo attachment was present in the prompt workspace, so a vector PCS LearnSphere brand mark is included at `frontend/src/assets/pcs-logo.svg` and rendered through `frontend/src/components/ui/PcsLogo.jsx`. To swap in your exact PNG/SVG PCS logo, replace `frontend/src/assets/pcs-logo.svg` (or update the import in `PcsLogo.jsx`).

## Seeded Demo Accounts (Password: `Password@123`)

| Role | Company | Email |
| :--- | :--- | :--- |
| Super Admin | Pavitha Consultancy Services (PCS) | `jesipcs@gmail.com` |
| PCS Trainer | Pavitha Consultancy Services (PCS) | `arunpcs@gmail.com` |
| PCS Trainer | Pavitha Consultancy Services (PCS) | `divyapcs@gmail.com` |
| PCS Student | Pavitha Consultancy Services (PCS) | `pcsstudent@gmail.com` |
| Vendor Admin | ABC Technologies | `vendor@abc.gmail.com` |
| Vendor Trainer | ABC Technologies | `sundartrainer@abc.gmail.com` |
| Vendor Student | ABC Technologies | `abcstudent@gmail.com` |
| Vendor Admin | XYZ Solutions | `vendor@xyz.gmail.com` |
| Vendor Student | XYZ Solutions | `xyzstudent@gmail.com` |
| Vendor Admin (Pending) | Delta Cloud Systems | `karthik@deltacloud.io` |
