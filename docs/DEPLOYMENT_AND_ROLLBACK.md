# FastConnect — Automated EC2 Deployment, Monitoring & Rollback Guide

## 1. Architecture Overview

- **CI (`.github/workflows/ci.yml`)**: Runs on `push` / `pull_request` to `main` and `develop`. Executes TypeScript `typecheck`, `build`, `test`, `lint`, Rust `fmt`, `clippy`, `test`, PostgreSQL migration idempotency + destructive-SQL guard, builds immutable `sha-<12>` Docker images, scans with Trivy (`CRITICAL`), and pushes verified images to GHCR.
- **CD (`.github/workflows/deploy.yml`)**: Runs after `CI` succeeds on `main` (or via `workflow_dispatch` for `staging` / `production` / manual `rollback_to_tag`). Enforces `concurrency`, GitHub Environment protection rules, and pinned SSH host-key verification.
- **On-EC2 Lifecycle (`scripts/deploy-ec2.sh`)**:
  1. Validates `.env` without printing secrets.
  2. Records previous release tag (`/var/lib/fastconnect/previous_release`).
  3. Runs pre-deploy PostgreSQL backup (`scripts/backup-restore-dr.sh`).
  4. Pulls immutable `sha-<12>` images before replacing running containers.
  5. Applies backward-compatible SQL migrations (`scripts/migrate.sh`).
  6. Rolls out application services (`api`, `scheduler`, `mailbox-service`, `mail-engine`, `web`, `mail`, `admin`), updates monitoring (`node-exporter`, `prometheus`, `grafana`), and reloads `nginx`.
  7. Runs `scripts/smoke-test.sh`. If any check fails, automatically runs `scripts/rollback-ec2.sh` and logs the outcome to `/var/lib/fastconnect/releases.jsonl`.

## 2. Required GitHub Repository Configuration

### GitHub Environments
1. Create `staging` and `production` environments in **Settings → Environments**.
2. Enable **Required reviewers** on `production` so only authorized administrators can approve production rollouts or manual rollbacks.
3. Enable branch protection on `main` requiring CI status checks (`TypeScript Build, Lint & Tests`, `Rust Format, Clippy & Tests`, `PostgreSQL Schema Migration Smoke Test`, `Build, Scan & Publish Immutable Images`).

### Required GitHub Secrets
| Secret | Description |
|---|---|
| `EC2_HOST` | EC2 Elastic IP (`56.228.75.94`) or SSH hostname |
| `EC2_DEPLOY_USER` | Dedicated non-root deploy user (e.g. `deploy` or `ubuntu`) |
| `EC2_DEPLOY_KEY` | Dedicated Ed25519 private SSH key for CI deployments |
| `EC2_SSH_KNOWN_HOSTS` | Output of `ssh-keyscan -H 56.228.75.94` (pinned host key; never disable host-key checking) |
| `EC2_DEPLOY_PATH` | Optional override (defaults to `/opt/apps/mail-service/current/email-marketing-software`) |

## 3. EC2 Host & IAM Setup

### Dedicated Deployment User (Non-Root)
```bash
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo mkdir -p /var/lib/fastconnect /var/backups/mailplat
sudo chown -R deploy:deploy /var/lib/fastconnect /var/backups/mailplat /opt/apps/mail-service
```

### Least-Privilege S3 Backup IAM Policy (Optional Off-Host Backups)
Attach an EC2 instance profile with permissions scoped solely to your backup bucket:
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:ListBucket"],
      "Resource": [
        "arn:aws:s3:::YOUR-FASTCONNECT-BACKUPS",
        "arn:aws:s3:::YOUR-FASTCONNECT-BACKUPS/*"
      ]
    }
  ]
}
```
Set `BACKUP_S3_URI=s3://YOUR-FASTCONNECT-BACKUPS/postgres` and `BACKUP_ENCRYPTION_PASSPHRASE=<strong-passphrase>` in `.env`.

## 4. Manual Rollback & Disaster Recovery

- **Rollback via GitHub Actions**: Trigger **Deploy to EC2** (`workflow_dispatch`) with `target_environment=production` and `rollback_to_tag=sha-<previous>`.
- **Rollback via SSH**:
  ```bash
  cd /opt/apps/mail-service/current/email-marketing-software
  ./scripts/rollback-ec2.sh
  ```
- **Release History**: View `/var/lib/fastconnect/releases.jsonl` on EC2 for release IDs, commit SHAs, migration status, smoke-test results, rollback status, and duration.
