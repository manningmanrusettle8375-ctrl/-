param(
  [string]$ProjectId = $env:GOOGLE_CLOUD_PROJECT,
  [string]$Region = $(if ($env:CLOUD_RUN_REGION) { $env:CLOUD_RUN_REGION } else { "asia-east1" }),
  [string]$Service = $(if ($env:CLOUD_RUN_SERVICE) { $env:CLOUD_RUN_SERVICE } else { "marvis-studio" })
)

$ErrorActionPreference = "Stop"

if (-not $ProjectId) {
  throw "Missing ProjectId. Set GOOGLE_CLOUD_PROJECT or pass -ProjectId your-project-id."
}

if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
  throw "gcloud CLI was not found. Install Google Cloud CLI and run gcloud auth login first."
}

$image = "gcr.io/$ProjectId/$Service"

Write-Host "Using project: $ProjectId"
Write-Host "Using region:  $Region"
Write-Host "Using service: $Service"
Write-Host "Building image: $image"

gcloud config set project $ProjectId
gcloud builds submit --tag $image .

gcloud run deploy $Service `
  --image $image `
  --region $Region `
  --platform managed `
  --allow-unauthenticated `
  --port 8080 `
  --set-env-vars NODE_ENV=production,REQUIRE_PRODUCTION_READY=false,STORE_DRIVER=firestore

Write-Host ""
Write-Host "Deployment command finished."
Write-Host "Next: configure secrets/env vars in Cloud Run, then set REQUIRE_PRODUCTION_READY=true after /ready passes."
