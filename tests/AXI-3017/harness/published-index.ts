import { execFileSync } from 'node:child_process';

/** The container that serves the pages of the stack, and with them the published validation records of the methods. */
const { WEB_CONTAINER } = process.env;
export const HAS_WEB = Boolean(WEB_CONTAINER);
export const NO_WEB = 'set WEB_CONTAINER to the container that serves the pages of the stack';

const INDEX = '/usr/share/nginx/html/r-equivalence/index.json';
const inWeb = (command: string, input?: string) => execFileSync('docker', ['exec', '-i', WEB_CONTAINER!, 'sh', '-c', command], { input }).toString();

interface Index { versions: Record<string, { methods: Record<string, string> }> }

/** While `act` runs, the index has no record for this method. */
export async function withoutRecordOf(method: string, act: () => Promise<void>): Promise<void> {
  const index = JSON.parse(inWeb(`cat ${INDEX}`)) as Index;
  for (const { methods } of Object.values(index.versions)) delete methods[method];
  await meanwhile(() => inWeb(`cat > ${INDEX}`, JSON.stringify(index)), act);
}

/** While `act` runs, the index is not there to be read. */
export const withoutIndex = (act: () => Promise<void>) => meanwhile(() => inWeb(`rm ${INDEX}`), act);

async function meanwhile(change: () => void, act: () => Promise<void>): Promise<void> {
  inWeb(`cp -p ${INDEX} /tmp/index.json`);
  try {
    change();
    await act();
  } finally {
    inWeb(`cp -p /tmp/index.json ${INDEX}`);
  }
}
