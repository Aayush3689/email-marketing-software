import {
  ChangeResourceRecordSetsCommand,
  GetChangeCommand,
  GetHostedZoneCommand,
  ListHostedZonesByNameCommand,
  ListResourceRecordSetsCommand,
  Route53Client,
  type RRType,
  type ResourceRecordSet,
} from '@aws-sdk/client-route-53';
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts';
import { redactProviderSecrets } from '../credential-vault.js';
import { DNS_PROVIDER_REGISTRY } from '../registry.js';
import {
  DnsProviderApiError,
  type DnsChangeStatusResult,
  type DnsProviderAdapter,
  type DnsProviderZone,
  type DnsRecordMutationInput,
  type DnsRecordMutationResult,
  type ProviderConnectionContext,
  type ProviderDnsRecord,
  normalizeProviderFqdn,
  toRelativeHost,
} from '../types.js';
import { unquoteDnsTxt } from './http-helper.js';

const R53_CAPS = DNS_PROVIDER_REGISTRY.find((p) => p.providerId === 'route53')!.supportedCapabilities;

function normalizeHostedZoneId(rawId: string): string {
  return rawId.trim().replace(/^\/hostedzone\//i, '');
}

function normalizeChangeId(rawId: string): string {
  return rawId.trim().replace(/^\/change\//i, '');
}

function quoteRoute53TxtValue(val: string): string {
  const clean = val.replace(/"/g, '\\"');
  if (clean.length <= 255) {
    return `"${clean}"`;
  }
  const chunks: string[] = [];
  for (let i = 0; i < clean.length; i += 255) {
    chunks.push(`"${clean.slice(i, i + 255)}"`);
  }
  return chunks.join(' ');
}

function formatRoute53RecordValue(input: DnsRecordMutationInput): string {
  if (input.type === 'TXT') {
    return quoteRoute53TxtValue(input.content);
  }
  if (input.type === 'MX') {
    const cleanTarget = input.content.replace(/\.+$/, '');
    return `${input.priority ?? 10} ${cleanTarget}.`;
  }
  if (input.type === 'CNAME') {
    return `${input.content.replace(/\.+$/, '')}.`;
  }
  return input.content.trim();
}

export interface Route53AdapterDependencies {
  createRoute53Client?: (ctx: ProviderConnectionContext) => Promise<Route53Client>;
}

async function resolveRoute53Client(ctx: ProviderConnectionContext): Promise<Route53Client> {
  const customFactory = (ctx as ProviderConnectionContext & { route53Client?: Route53Client }).route53Client;
  if (customFactory) {
    return customFactory;
  }

  const region = ctx.credentials.region?.trim() || 'us-east-1';
  const roleArn = ctx.credentials.roleArn?.trim();

  if (roleArn) {
    if (!/^arn:aws[a-z-]*:iam::\d{12}:role\/.+/i.test(roleArn)) {
      throw new DnsProviderApiError({
        providerId: 'route53',
        code: 'INVALID_ROLE_ARN',
        statusCode: 400,
        message: 'Route 53 IAM Role ARN must match arn:aws:iam::<account-id>:role/<role-name>. Never use AWS root credentials.',
      });
    }

    const sts = new STSClient({ region });
    const assumed = await sts.send(
      new AssumeRoleCommand({
        RoleArn: roleArn,
        RoleSessionName: `fastconnect-dns-${Date.now()}`,
        ...(ctx.credentials.externalId?.trim()
          ? { ExternalId: ctx.credentials.externalId.trim() }
          : {}),
        DurationSeconds: 900,
      })
    );

    if (!assumed.Credentials?.AccessKeyId || !assumed.Credentials.SecretAccessKey) {
      throw new DnsProviderApiError({
        providerId: 'route53',
        code: 'STS_ASSUME_FAILED',
        statusCode: 401,
        message: 'STS AssumeRole succeeded without temporary credentials.',
      });
    }

    return new Route53Client({
      region,
      credentials: {
        accessKeyId: assumed.Credentials.AccessKeyId,
        secretAccessKey: assumed.Credentials.SecretAccessKey,
        ...(assumed.Credentials.SessionToken ? { sessionToken: assumed.Credentials.SessionToken } : {}),
      },
    });
  }

  if (ctx.credentials.accessKeyId?.trim() && ctx.credentials.secretAccessKey?.trim() && ctx.credentials.sessionToken?.trim()) {
    return new Route53Client({
      region,
      credentials: {
        accessKeyId: ctx.credentials.accessKeyId.trim(),
        secretAccessKey: ctx.credentials.secretAccessKey.trim(),
        sessionToken: ctx.credentials.sessionToken.trim(),
      },
    });
  }

  throw new DnsProviderApiError({
    providerId: 'route53',
    code: 'MISSING_ROLE_CREDENTIALS',
    statusCode: 400,
    message: 'Route 53 requires an IAM Role ARN (recommended with ExternalId) or temporary STS session credentials. Root/long-lived IAM user keys are not accepted.',
  });
}

function mapRoute53Error(err: unknown): DnsProviderApiError {
  if (err instanceof DnsProviderApiError) return err;
  const msg = redactProviderSecrets(err instanceof Error ? err.message : String(err));
  const code = (err as { name?: string })?.name || 'ROUTE53_ERROR';
  return new DnsProviderApiError({
    providerId: 'route53',
    code,
    statusCode: code === 'AccessDenied' ? 403 : 502,
    message: msg,
  });
}

export function createRoute53Adapter(deps?: Route53AdapterDependencies): DnsProviderAdapter {
  const getClient = (ctx: ProviderConnectionContext) =>
    deps?.createRoute53Client ? deps.createRoute53Client(ctx) : resolveRoute53Client(ctx);

  return {
    providerId: 'route53',
    capabilities: R53_CAPS,

    async authenticate(ctx) {
      const res = await this.validateCredentials(ctx);
      if (!res.valid) {
        throw new DnsProviderApiError({
          providerId: 'route53',
          code: 'AUTH_FAILED',
          statusCode: 401,
          message: res.error ?? 'Failed to assume Route 53 IAM role.',
        });
      }
      return {
        authenticated: true,
        ...(res.accountLabel ? { accountLabel: res.accountLabel } : {}),
        ...(res.metadata ? { metadata: res.metadata } : {}),
        message: 'AWS STS session assumed and Route 53 permissions validated.',
      };
    },

    async validateCredentials(ctx) {
      try {
        const zones = await this.listZones(ctx);
        return {
          valid: true,
          accountLabel: ctx.credentials.roleArn?.trim() || 'AWS STS Route 53 Session',
          permissionsChecked: ['sts:AssumeRole', 'route53:ListHostedZonesByName'],
          metadata: {
            accessibleZones: String(zones.length),
            region: ctx.credentials.region?.trim() || 'us-east-1',
          },
        };
      } catch (err) {
        const mapped = mapRoute53Error(err);
        return { valid: false, error: mapped.message };
      }
    },

    async listZones(ctx) {
      try {
        const client = await getClient(ctx);
        const zones: DnsProviderZone[] = [];
        let dnsName: string | undefined;
        let hostedZoneId: string | undefined;

        for (let page = 0; page < 10; page += 1) {
          const out = await client.send(
            new ListHostedZonesByNameCommand({
              MaxItems: 100,
              ...(dnsName ? { DNSName: dnsName } : {}),
              ...(hostedZoneId ? { HostedZoneId: hostedZoneId } : {}),
            })
          );
          for (const hz of out.HostedZones ?? []) {
            if (!hz.Id || !hz.Name || hz.Config?.PrivateZone) continue;
            zones.push({
              zoneId: normalizeHostedZoneId(hz.Id),
              zoneName: normalizeProviderFqdn(hz.Name),
              providerId: 'route53',
              status: 'active',
            });
          }
          if (!out.IsTruncated || !out.NextDNSName) break;
          dnsName = out.NextDNSName;
          hostedZoneId = out.NextHostedZoneId;
        }
        return zones;
      } catch (err) {
        throw mapRoute53Error(err);
      }
    },

    async getZone(ctx, zoneIdOrDomain) {
      const clean = normalizeHostedZoneId(zoneIdOrDomain);
      try {
        const client = await getClient(ctx);
        if (/^Z[A-Z0-9]+$/i.test(clean)) {
          const hz = await client.send(new GetHostedZoneCommand({ Id: clean }));
          if (!hz.HostedZone?.Id || !hz.HostedZone.Name) return null;
          return {
            zoneId: normalizeHostedZoneId(hz.HostedZone.Id),
            zoneName: normalizeProviderFqdn(hz.HostedZone.Name),
            providerId: 'route53',
            status: 'active',
            ...(hz.DelegationSet?.NameServers
              ? { nameservers: hz.DelegationSet.NameServers.map(normalizeProviderFqdn) }
              : {}),
          };
        }
        const all = await this.listZones(ctx);
        const fqdn = normalizeProviderFqdn(zoneIdOrDomain);
        return all.find((z) => z.zoneName === fqdn) ?? null;
      } catch (err) {
        const mapped = mapRoute53Error(err);
        if (mapped.code === 'NoSuchHostedZone') return null;
        throw mapped;
      }
    },

    async listRecords(ctx, zone) {
      try {
        const client = await getClient(ctx);
        const records: ProviderDnsRecord[] = [];
        let startName: string | undefined;
        let startType: RRType | undefined;

        for (let page = 0; page < 20; page += 1) {
          const out = await client.send(
            new ListResourceRecordSetsCommand({
              HostedZoneId: normalizeHostedZoneId(zone.zoneId),
              MaxItems: 300,
              ...(startName ? { StartRecordName: startName } : {}),
              ...(startType ? { StartRecordType: startType } : {}),
            })
          );
          for (const rr of out.ResourceRecordSets ?? []) {
            if (!rr.Name || !rr.Type) continue;
            const rrType = rr.Type;
            const host = normalizeProviderFqdn(rr.Name);
            const rrValues = rr.ResourceRecords ?? [];
            rrValues.forEach((rv, idx) => {
              const rawVal = rv.Value ?? '';
              let content = rawVal;
              let priority: number | undefined;
              if (rrType === 'TXT') {
                content = unquoteDnsTxt(rawVal);
              } else if (rrType === 'MX') {
                const match = /^(\d+)\s+(.+)$/.exec(rawVal.trim());
                if (match) {
                  priority = Number(match[1]);
                  content = normalizeProviderFqdn(match[2]!);
                }
              } else if (rrType === 'CNAME') {
                content = normalizeProviderFqdn(rawVal);
              }

              records.push({
                id: `${host}|${rrType}|${idx}`,
                type: rrType,
                name: host,
                relativeName: toRelativeHost(host, zone.zoneName),
                content,
                ttl: rr.TTL ?? 300,
                ...(priority !== undefined ? { priority } : {}),
              });
            });
          }
          if (!out.IsTruncated || !out.NextRecordName) break;
          startName = out.NextRecordName;
          startType = out.NextRecordType;
        }
        return records;
      } catch (err) {
        throw mapRoute53Error(err);
      }
    },

    async createRecord(ctx, zone, input, allZoneRecords) {
      return this.updateRecord(ctx, zone, undefined, input, allZoneRecords);
    },

    async updateRecord(ctx, zone, existingRecordId, input, allZoneRecords): Promise<DnsRecordMutationResult> {
      try {
        const client = await getClient(ctx);
        const existingList = allZoneRecords ?? (await this.listRecords(ctx, zone));
        const normHost = normalizeProviderFqdn(input.hostname);

        // Route 53 stores all values of (Name, Type) inside a single ResourceRecordSet.
        // Preserve unrelated records (e.g., apex verification TXT) while updating/appending cleanly.
        const sameRrset = existingList.filter(
          (r) => r.name === normHost && r.type.toUpperCase() === input.type
        );
        const filteredSiblingValues = sameRrset.filter((r) => {
          if (existingRecordId && r.id === existingRecordId) return false;
          if (input.type === 'TXT' && /^v=spf1\b/i.test(input.content) && /^v=spf1\b/i.test(r.content)) {
            return false;
          }
          if (r.content === input.content) return false;
          return true;
        });

        const formattedSiblings = filteredSiblingValues.map((sib) => ({
          Value: formatRoute53RecordValue({
            type: input.type,
            hostname: normHost,
            relativeHost: sib.relativeName,
            content: sib.content,
            ttl: sib.ttl,
            ...(sib.priority !== undefined ? { priority: sib.priority } : {}),
          }),
        }));

        const rrSet: ResourceRecordSet = {
          Name: `${normHost}.`,
          Type: input.type as RRType,
          TTL: Math.max(60, input.ttl || 300),
          ResourceRecords: [...formattedSiblings, { Value: formatRoute53RecordValue(input) }],
        };

        const res = await client.send(
          new ChangeResourceRecordSetsCommand({
            HostedZoneId: normalizeHostedZoneId(zone.zoneId),
            ChangeBatch: {
              Comment: `FastConnect automated DNS update for ${normHost} (${input.type})`,
              Changes: [
                {
                  Action: 'UPSERT',
                  ResourceRecordSet: rrSet,
                },
              ],
            },
          })
        );

        const changeId = res.ChangeInfo?.Id ? normalizeChangeId(res.ChangeInfo.Id) : undefined;
        const rawStatus = res.ChangeInfo?.Status ?? 'PENDING';
        return {
          recordId: `${normHost}|${input.type}`,
          ...(changeId ? { changeId } : {}),
          status: rawStatus === 'INSYNC' ? 'applied' : 'pending',
          rawStatus,
        };
      } catch (err) {
        throw mapRoute53Error(err);
      }
    },

    async deleteRecord(ctx, zone, existingRecordId, recordMeta) {
      if (!recordMeta) {
        throw new DnsProviderApiError({
          providerId: 'route53',
          code: 'RECORD_META_REQUIRED',
          statusCode: 400,
          message: 'Route 53 delete requires full RRset metadata.',
        });
      }
      try {
        const client = await getClient(ctx);
        const all = await this.listRecords(ctx, zone);
        const remaining = all.filter(
          (r) => r.name === recordMeta.name && r.type === recordMeta.type && r.id !== existingRecordId
        );
        const action = remaining.length > 0 ? 'UPSERT' : 'DELETE';
        const rrList =
          remaining.length > 0
            ? remaining.map((r) => ({
                Value: formatRoute53RecordValue({
                  type: r.type as DnsRecordMutationInput['type'],
                  hostname: r.name,
                  relativeHost: r.relativeName,
                  content: r.content,
                  ttl: r.ttl,
                  ...(r.priority !== undefined ? { priority: r.priority } : {}),
                }),
              }))
            : [
                {
                  Value: formatRoute53RecordValue({
                    type: recordMeta.type as DnsRecordMutationInput['type'],
                    hostname: recordMeta.name,
                    relativeHost: recordMeta.relativeName,
                    content: recordMeta.content,
                    ttl: recordMeta.ttl,
                    ...(recordMeta.priority !== undefined ? { priority: recordMeta.priority } : {}),
                  }),
                },
              ];

        const out = await client.send(
          new ChangeResourceRecordSetsCommand({
            HostedZoneId: normalizeHostedZoneId(zone.zoneId),
            ChangeBatch: {
              Changes: [
                {
                  Action: action,
                  ResourceRecordSet: {
                    Name: `${normalizeProviderFqdn(recordMeta.name)}.`,
                    Type: recordMeta.type as RRType,
                    TTL: Math.max(60, recordMeta.ttl || 300),
                    ResourceRecords: rrList,
                  },
                },
              ],
            },
          })
        );
        return {
          deleted: true,
          ...(out.ChangeInfo?.Id ? { changeId: normalizeChangeId(out.ChangeInfo.Id) } : {}),
        };
      } catch (err) {
        throw mapRoute53Error(err);
      }
    },

    async getChangeStatus(ctx, _zone, changeId): Promise<DnsChangeStatusResult> {
      try {
        const client = await getClient(ctx);
        const out = await client.send(
          new GetChangeCommand({ Id: normalizeChangeId(changeId) })
        );
        const status = out.ChangeInfo?.Status === 'INSYNC' ? 'insync' : 'pending';
        return {
          changeId: normalizeChangeId(changeId),
          status,
          ...(out.ChangeInfo?.Status ? { detail: out.ChangeInfo.Status } : {}),
        };
      } catch (err) {
        throw mapRoute53Error(err);
      }
    },

    async disconnect() {
      return { disconnected: true };
    },
  };
}

export const route53Adapter = createRoute53Adapter();
