# SyllabusMapper

AI-powered curriculum alignment. SyllabusMapper takes a course's **learning
outcomes**, **weekly topics**, and **assessments**, then runs two AI passes:

1. **Alignment matrix** — maps every topic and assessment to the outcomes it
   addresses, with a strength rating (strong / partial / none).
2. **Gap analysis** — flags constructive-alignment gaps, over-assessed
   outcomes, and coverage issues, with actionable suggestions.

Both results are returned as JSON and rendered in an editable, single-page UI.

## Architecture

- `server.js` — Express server. Serves the static frontend and exposes
  `POST /api/syllabusmapper`, which orchestrates the two LLM calls.
- `public/syllabusmapper.html` + `public/syllabusmapper.js` — the editable UI.
- The Z.AI API key is read from `process.env.ZAI_API_KEY` **on the server only**
  and is never sent to the browser.

## Security

- All secrets come from environment variables via `.env` (see `.env.example`).
- `.env` is git-ignored and never committed.
- The API key stays server-side; the browser only talks to `/api/syllabusmapper`.
- Note: the endpoint has no authentication. Add access control before exposing
  it publicly (e.g. Cloud Run IAM, an API gateway, or an auth proxy).

## Run locally

```bash
# 1. Install dependencies
npm install

# 2. Configure secrets
cp .env.example .env
# edit .env and set ZAI_API_KEY

# 3. Start the server
npm start
# open http://localhost:8080
```

## Configuration

All config is read from the environment (loaded from `.env` locally):

| Variable      | Required | Default                                          | Purpose                         |
|---------------|----------|--------------------------------------------------|---------------------------------|
| `ZAI_API_KEY` | yes      | —                                                | Z.AI API key (server-side only) |
| `ZAI_API_URL` | no       | `https://api.z.ai/api/paas/v4/chat/completions`  | Chat completions endpoint       |
| `ZAI_MODEL`   | no       | `glm-4.6`                                         | Model used for both passes      |
| `PORT`        | no       | `8080`                                            | Listen port (set by Cloud Run)  |

## Deploy to Google Cloud Run

Prerequisites: a Google Cloud project with billing enabled, the
[`gcloud` CLI](https://cloud.google.com/sdk/docs/install) installed and
authenticated (`gcloud auth login`).

```bash
# Set your project and region
export PROJECT_ID="your-gcp-project"
export REGION="us-central1"
gcloud config set project "$PROJECT_ID"

# Store the API key securely in Secret Manager (recommended)
echo -n "your-zai-api-key" | gcloud secrets create ZAI_API_KEY --data-file=-

# Build and deploy from source (Cloud Build uses the Dockerfile)
gcloud run deploy syllabusmapper \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --set-secrets "ZAI_API_KEY=ZAI_API_KEY:latest" \
  --set-env-vars "ZAI_MODEL=glm-4.6"
```

The command prints a service URL when it finishes. Cloud Run injects `PORT`
automatically, so no port flag is needed.

To rotate the key later:

```bash
echo -n "new-key" | gcloud secrets versions add ZAI_API_KEY --data-file=-
gcloud run services update syllabusmapper --region "$REGION" \
  --set-secrets "ZAI_API_KEY=ZAI_API_KEY:latest"
```

> **Production note:** `--allow-unauthenticated` makes the endpoint public.
> Drop that flag (and use Cloud Run IAM or an auth proxy) if the tool should
> not be open to the internet.

## Build the container manually (optional)

```bash
docker build -t syllabusmapper .
docker run -p 8080:8080 --env-file .env syllabusmapper
```


