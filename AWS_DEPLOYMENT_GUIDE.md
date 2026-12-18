# AWS deployment

Start with the [release checklist](RELEASE.md). Use staging before changing the existing installation. Review the target account, region, resources and costs with the operator.

## API and web on one origin

1. Prepare a Linux host with Docker and Compose. The optional scripts/setup_aws_ec2.sh installs Docker on Ubuntu and changes firewall rules. Review it before use. Restrict SSH access to trusted operators and allow HTTP from the TLS proxy only. Keep backend port 8000 private.
2. Set the project-root .env using compose.env.example. Configure persistent storage and backups. For RDS supply the application PostgreSQL URL with TLS and the appropriate trusted CA. Keep database access restricted to the backend.
3. Use the Compose steps in RELEASE.md. Point an HTTPS load balancer at Nginx on port 80. Set its health path to /api/health/ready. Send both web and API traffic to this origin. Use the same public HTTPS origin for the Android build.
4. Run the deployed smoke check. Initialize the first superadmin only on an empty installation and remove the setup key. Apply configuration changes by recreating affected containers.

## Optional separate static site

Keep the S3 frontend bucket private and configure CloudFront origin access control. Redirect viewers to HTTPS. Set index.html as the root and rewrite application routes such as /admin/dashboard to index.html. Preserve real errors for scripts and styles. The API remains a separate HTTPS service.

Set VITE_API_ORIGIN to the API origin before building. Add the exact frontend HTTPS origin and https://localhost to the backend CORS list. The optional deployment script requires the target bucket and accepts a distribution ID. It uploads versioned assets before replacing the index. It does not delete previous assets. Running it publishes the frontend.

```bash
VITE_API_ORIGIN=https://api.example.com bash scripts/deploy_frontend_s3.sh YOUR_FRONTEND_BUCKET YOUR_DISTRIBUTION_ID
python backend/check_deployment.py --api https://api.example.com --web https://booking.example.com
```

## Private receipts and photos

Keep customer content separate from frontend assets. Enable S3 public access blocking. Set USE_CLOUD_STORAGE=true, AWS_REGION and AWS_S3_BUCKET_NAME. Prefer the instance role for access to the photos and pdfs prefixes. Protect local copies and include S3-only objects in independent backup and recovery plans. The app checks signed receipt links and uses temporary S3 URLs when the local copy is unavailable. Do not map these prefixes into the public frontend distribution.

Verify the private bucket and cloud-only receipt path using a test record in staging. The automated cloud link test uses a simulated S3 client and cannot validate live IAM policies, TLS, CDN configuration or storage permissions.
