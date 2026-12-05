# FastConnect Multi-Provider Automatic DNS Management

FastConnect automates DNS setup (`_mailplat-verify`, SPF, DKIM, DMARC, MX, custom return-path, and optional tracking CNAMEs) while keeping customer credentials isolated, encrypted at rest, and safely gated.

## 1. Provider Authorization Matrix (Official Mechanisms Only)

| Provider | Tier | Primary Auth Flow | Fallback Flow | Server Status | Notes |
| --- | --- | --- | --- | --- | --- |
| **Cloudflare** | Tier 1 | OAuth 2.0 + PKCE (`S256`) when `CLOUDFLARE_OAUTH_CLIENT_ID` is configured | Scoped API Token (`Zone:Read`, `DNS:Edit`) | Beta (Sandbox Required) | Enforces `proxied: false` (DNS-only) on all mail/auth records |
| **Amazon Route 53** | Tier 1 | Cross-Account IAM Role Delegation (`sts:AssumeRole` + `ExternalId`) | — | Beta (Sandbox Required) | Never requests AWS root or long-lived user secret keys; polls `GetChange` until `INSYNC` |
| **GoDaddy** | Tier 1 | Domain Connect (when `_domainconnect` present) + API Key/Secret | Scoped PAT (`sso-key` / v3 Bearer) | Beta (Sandbox Required) | Preserves unrelated `@` TXT records rather than wiping root TXT via `PUT` |
| **Spaceship** | Tier 1 | Guided API Manager Key & Secret (`dnsrecords:read`, `dnsrecords:write`) | — | Beta (Sandbox Required) | Spaceship has no OAuth2; enforces `force: false` & case-sensitive TXT deletes |
| **Namecheap** | Tier 1 | Guided IP-Whitelisted API Key | — | Beta (Sandbox Required) | Enforces `IsUsingOurDNS=true`; preserves existing web `A`/`CNAME` records across `setHosts` |
| **Porkbun** | Tier 1 | Guided API Key + Secret Key (`v3` JSON API) | Domain Connect (where supported) | Beta (Sandbox Required) | Domain must have API Access enabled per domain in Porkbun panel |
| **Tier 2 & Tier 3** | Tier 2/3 | Google Cloud DNS, Azure DNS, DigitalOcean, Hetzner, Vultr, Linode, Akamai Edge DNS, OVHcloud, Gandi, DNSimple, Hostinger, Bunny DNS, deSEC, Vercel, Netlify, ClouDNS, DNS Made Easy | Manual DNS Setup | Coming soon (`planned`) | Shown cleanly as roadmap items; never mocked |

## 2. Enabling One-Click Cloudflare OAuth 2.0 (Optional)

1. Register an OAuth application with Cloudflare (`https://dash.cloudflare.com/oauth2/...`) using callback URI:
   ```
   https://<your-api-domain>/v1/dns-oauth/cloudflare/callback
   ```
2. Add to `.env`:
   ```env
   CLOUDFLARE_OAUTH_CLIENT_ID=your_cloudflare_oauth_client_id
   CLOUDFLARE_OAUTH_CLIENT_SECRET=your_cloudflare_oauth_client_secret # if confidential client
   PUBLIC_APP_URL=https://app.yourdomain.com
   ```
3. PKCE (`S256`) and single-use SHA-256 CSRF state validation (`dns_oauth_states` table in `0011_dns_oauth_states.sql`) are always enforced automatically.

## 3. Environment & Production Safety Gate

- Customer browsers **cannot** choose between `sandbox` and `production`. `environment` is strictly derived from server configuration (`DNS_PROVIDER_ENVIRONMENT` / `NODE_ENV`).
- Production live writes require both:
  1. `DNS_AUTO_APPLY_ENABLED=true` on the API server, AND
  2. Explicit customer confirmation (`approved: true`) after inspecting the diff preview.
- Non-destructive rules built into [`buildSafeDnsChangePlan`](../apps/api/src/services/dns-providers/dns-change-planner.ts):
  - Never deletes unrelated apex TXT verification records or third-party DKIM selectors.
  - Consolidates single SPF records safely; marks multiple SPF records or `>10` DNS lookups as `manual_required`.
  - Never overwrites an active customer DMARC policy.
  - Blocks overwriting conflicting external MX records automatically.
  - Never touches apex web `A`, `AAAA`, or `CNAME` records.
