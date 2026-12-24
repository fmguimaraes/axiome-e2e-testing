import { withStandIn } from '../../AXI-3006/harness/stand-in';

/** AXI-3097, AXI-3106: the service that keeps the memory, with other settings. */
export const withOrganizationService = (settings: Record<string, string>, act: (logs: () => string) => Promise<void>) =>
  withStandIn('organization-service', { settings }, act);
