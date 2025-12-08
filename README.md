# Script Studio AI

Script Studio AI is a web application for generating, editing, and managing short-form video scripts using AI. Users can create multiple scripts, highlight any section for targeted rewrites, undo AI edits, and optionally provide their own OpenRouter API key and model.

This project includes a React frontend and a Node/Express backend, both containerized with Docker and deployable to Google Cloud Run with GitHub Actions CI/CD.

## Features

- Script generation from a prompt and approximate duration
- Highlight-based AI editing that only rewrites the selected text
- Preview panel to compare “before vs after” and approve or reject edits
- Undo support for the most recent applied AI edit
- Script Library for managing multiple saved scripts (create, switch, delete)
- Editable script titles with timestamps stored in localStorage
- Demo mode using a shared OpenRouter key and model
- Custom mode where users provide their own OpenRouter API key and model
- Regeneration flow that can either reuse a blank script or create a new version
- Responsive UI designed for both mobile and desktop
- Modals for Scripts, Settings, and Regenerate to keep the main editor clean
- Jest test suite for backend endpoints
- GitHub Actions CI/CD pipeline for automated testing and deployment

## Technology Stack

Frontend:
- React + TypeScript
- Vite
- Tailwind CSS
- LocalStorage for script and settings persistence
- TanStack Router installed (app currently uses a single-page workflow)

Backend:
- Node.js + Express + TypeScript
- Axios to call the OpenRouter chat completions API

DevOps / Tooling:
- Docker & Docker Compose
- Google Cloud Run
- GitHub Actions (CI/CD)
- Jest for backend testing

## Architecture Summary

Frontend:
- Single-page editor with a top navigation bar and central script editor.
- Script Library is stored in localStorage as an array of script records:
  - `id`, `title`, `content`, `createdAt`, `updatedAt`.
- A script is considered the “current” script and is loaded into the main editor.
- Generation flow:
  - New users see a “Generate a script” panel first (or can skip and start blank).
  - After the first script exists, the editor becomes the primary view.
- Editing flow:
  - User selects text in the script textarea.
  - The selection, indices, and instruction are sent to the backend `/api/edit`.
  - The backend returns only the replacement text; frontend merges it into the script.
  - A preview panel shows old vs new before applying.
  - Once applied, the previous full script is stored for undo.
- Regeneration:
  - If the current script is blank, regeneration reuses that script entry.
  - If the script has content, regeneration creates a new script entry in the library.

Backend:
- Exposes three main endpoints:
  - `GET /health` – health check.
  - `POST /api/generate` – generate a full script.
  - `POST /api/edit` – rewrite only a selected range of the script.
- `getAiConfig()` centralizes the logic for:
  - Demo mode: uses shared `OPENROUTER_API_KEY` + default demo model (e.g. `openai/gpt-4.1`).
  - Custom mode: uses `userApiKey` and optional `userModel` from the request; defaults to `openai/gpt-5.1` if no custom model is provided.
- Both `/api/generate` and `/api/edit` return a consistent JSON shape:
  - `/api/generate`: `{ script, mode, modelUsed }`
  - `/api/edit`: `{ replacement, mode, modelUsed }`

## Running With Docker

Prerequisites:
- Docker
- Docker Compose

Steps:

1. Clone the repository:
   - `git clone https://github.com/milespries/script-studio-ai.git`
   - `cd script-studio-ai`

2. Create a `.env` file in the project root with:
   - `OPENROUTER_API_KEY=your_key_here`
   - `OPENROUTER_BASE_URL=https://openrouter.ai/api/v1`
   - `OPENROUTER_MODEL=openai/gpt-4.1`

3. Build and start the services:
   - `docker compose up --build`

4. Open in your browser:
   - Frontend: `http://localhost:3000`
   - Backend: `http://localhost:8080`

## Running Locally (Without Docker)

Backend:
1. `cd backend`
2. `npm install`
3. Ensure the root `.env` is configured as described above.
4. `npm run dev` (default: `http://localhost:8080`)

Frontend:
1. `cd frontend`
2. `npm install`
3. `npm run dev`
4. Open the Vite dev server URL (usually `http://localhost:3000`).

## Testing

The backend uses Jest to test core behavior of:

- `GET /health` – health check
- `POST /api/generate` – script generation
- `POST /api/edit` – selection-based edits

Axios is mocked so tests do not hit the real OpenRouter API.

Run tests from the `backend` directory:
- `npm test`

## Deployment (Google Cloud Run)

Backend:
- Containerized with Docker and deployed to Cloud Run.
- Reads configuration from environment variables:
  - `OPENROUTER_API_KEY`
  - `OPENROUTER_BASE_URL`
  - `OPENROUTER_MODEL`

Frontend:
- Built with Vite, with `VITE_API_BASE_URL` pointing at the deployed backend URL.
- Served from Cloud Run as a static frontend container.

## GitHub Actions CI/CD

The repository includes a GitHub Actions workflow that:

- Runs backend Jest tests on every push and pull request.
- Builds Docker images for both frontend and backend.
- Deploys frontend and backend to Google Cloud Run when changes are merged into `main`.
- Injects the live backend Cloud Run URL into the frontend build via `VITE_API_BASE_URL`.

This provides an automated path from commit → test → build → deploy.

## AI Tool Usage

AI tools were used to assist with multiple parts of this project, including:

- Drafting initial backend endpoints and refining the `/api/generate` and `/api/edit` contracts.
- Designing the selection-based editing logic and safely replacing text using index ranges.
- Exploring and refining frontend UI patterns (modals, script library layout, editor hints, banners).
- Structuring the localStorage model for scripts, settings, and current script ID.
- Drafting Jest test structures and axios mocking patterns for backend tests.
- Suggesting Dockerfile, docker-compose, and GitHub Actions workflow setups.
- Helping debug environment variable handling, selection edge cases, and undo behavior.
- Iterating on documentation such as this README and sprint summary notes.
