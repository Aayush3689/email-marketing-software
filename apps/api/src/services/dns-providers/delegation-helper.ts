import { randomBytes } from 'node:crypto';
import type { Route53DelegationTemplate } from '@mail/shared-types';

export function buildRoute53DelegationTemplate(params: {
  organizationId: string;
  trustedAccountId?: string;
  cfnTemplateUrl?: string;
  externalIdOverride?: string;
}): Route53DelegationTemplate {
  const shortOrg = params.organizationId.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'org';
  const externalId =
    params.externalIdOverride?.trim() || `fc-${shortOrg}-${randomBytes(8).toString('hex')}`;
  const trustedPrincipal = params.trustedAccountId?.trim()
    ? `arn:aws:iam::${params.trustedAccountId.trim()}:root`
    : 'arn:aws:iam::YOUR_FASTCONNECT_AWS_ACCOUNT_ID:root';

  const trustPolicy = {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: {
          AWS: trustedPrincipal,
        },
        Action: 'sts:AssumeRole',
        Condition: {
          StringEquals: {
            'sts:ExternalId': externalId,
          },
        },
      },
    ],
  };

  const permissionsPolicy = {
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'FastConnectRoute53Discovery',
        Effect: 'Allow',
        Action: [
          'route53:ListHostedZones',
          'route53:ListHostedZonesByName',
          'route53:GetHostedZone',
          'route53:GetChange',
        ],
        Resource: '*',
      },
      {
        Sid: 'FastConnectRoute53DnsRecords',
        Effect: 'Allow',
        Action: ['route53:ListResourceRecordSets', 'route53:ChangeResourceRecordSets'],
        Resource: 'arn:aws:route53:::hostedzone/*',
      },
    ],
  };

  let cloudFormationLaunchUrl: string | null = null;
  if (params.cfnTemplateUrl?.trim() && params.trustedAccountId?.trim()) {
    const launch = new URL('https://us-east-1.console.aws.amazon.com/cloudformation/home');
    launch.searchParams.set('region', 'us-east-1');
    const hashParams = new URLSearchParams({
      templateURL: params.cfnTemplateUrl.trim(),
      stackName: `FastConnect-Route53-${shortOrg}`,
      param_TrustedAccountId: params.trustedAccountId.trim(),
      param_ExternalId: externalId,
    });
    cloudFormationLaunchUrl = `${launch.toString()}#/stacks/create/review?${hashParams.toString()}`;
  }

  return {
    trustedAccountId: params.trustedAccountId?.trim() || null,
    externalId,
    roleNameSuggestion: `FastConnectRoute53Role-${shortOrg}`,
    trustPolicyJson: JSON.stringify(trustPolicy, null, 2),
    permissionsPolicyJson: JSON.stringify(permissionsPolicy, null, 2),
    cloudFormationLaunchUrl,
    consoleCreateRoleUrl:
      'https://us-east-1.console.aws.amazon.com/iam/home#/roles$new?step=type&selectedType=AWS_ACCOUNT',
  };
}
