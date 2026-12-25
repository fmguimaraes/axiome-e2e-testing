import { startAndEnd, withStandIn } from '../../AXI-3006/harness/stand-in';

/** AXI-3097, AXI-3106: the service that keeps the memory, with other settings. */
export const withOrganizationService = (settings: Record<string, string>, act: (logs: () => string) => Promise<void>) =>
  withStandIn('organization-service', { settings }, act);

/** How it ends, and what it says, with settings it must refuse. */
export const organizationServiceRefusing = (settings: Record<string, string>) => startAndEnd('organization-service', { settings });
