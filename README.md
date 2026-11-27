# Tallyporter

Tallyporter is a business-management application for small retailers. It includes a React frontend and a FastAPI backend, with PostgreSQL for persistent business data.

## Project layout

- `frontend/` — React, TypeScript and Vite web app.
- `backend/` — FastAPI API, SQLAlchemy models and Alembic database migrations.
- `vercel.json` — Vercel configuration for the web app and API in one project.

Local database files, virtual environments, dependency folders, build output, logs, and credentials are not part of the deployable source. Keep `.env` files private; only the `.env.example` templates belong in GitHub.

## Run locally on Windows

Use two PowerShell windows from the project folder.

### 1. Start the backend

```powershell
cd backend
Copy-Item .env.example .env
```

Edit `backend/.env` and set `DATABASE_URL` to a PostgreSQL database you own. For example:

```env
APP_ENV=development
DATABASE_URL=postgresql+psycopg://USERNAME:PASSWORD@HOST:5432/DATABASE
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

Then install the backend dependencies and start the API:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:APP_ENV="development"
$env:DATABASE_URL="postgresql+psycopg://USERNAME:PASSWORD@HOST:5432/DATABASE"
$env:CORS_ORIGINS="http://localhost:3000,http://127.0.0.1:3000"
python -m alembic -c alembic.ini upgrade head
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The API health check is [http://localhost:8000/api/v1/health](http://localhost:8000/api/v1/health). API documentation is at [http://localhost:8000/api/v1/docs](http://localhost:8000/api/v1/docs).

### 2. Start the frontend

In a second PowerShell window:

```powershell
cd frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 3000 --strictPort
```

Open [http://localhost:3000](http://localhost:3000). If a port is already in use, stop the other development server before starting another copy.

## Tests and production build

```powershell
cd backend
python -m compileall -q app alembic
python -m pytest -q
```

```powershell
cd frontend
npm ci
npm run lint
npm run build
```

PostgreSQL integration tests use `TALLYPORTER_TEST_DATABASE_URL` and should point to a disposable test database.

## Deploy on Vercel

The root `vercel.json` deploys the frontend and backend as services in one Vercel project. Link that project to the GitHub repository and use the project root as the Vercel root directory. Configure production environment variables in Vercel, including the PostgreSQL `DATABASE_URL`, exact frontend `CORS_ORIGINS`, and `AUTO_MIGRATE=true`. Do not set `DEV_AUTH_TOKEN` in production. The API uses Alembic migrations at startup when `AUTO_MIGRATE` is enabled.

After the GitHub repository is connected to Vercel, pushes to the configured production branch (usually `main`) trigger a production deployment; other branches can create preview deployments. Confirm the production branch and domain in the Vercel project’s Git and Domains settings.

## Payment behavior

For a UPI sale, the salesperson confirms the order, the API records the sale with an awaiting-payment status, and the bill displays a UPI QR. A QR scan is not proof of payment. After checking the payment in the UPI app, the salesperson confirms receipt in Tallyporter; the updated status is visible in the sales history to the salesperson and the business admin.

## Security and data

- Never commit `.env`, database URLs, passwords, bearer tokens, or production credentials.
- Use HTTPS and production-only CORS origins when hosting publicly.
- Keep business records in PostgreSQL and back up the database independently of the application deployment.
- A printed sales bill is not a statutory GST tax invoice unless the business has configured and verified all legally required invoice details.

