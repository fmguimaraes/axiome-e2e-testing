/**
 * Prints the token user-service gives to an agent run, as the gateway asks for it.
 * Local stack only. BACK_SRC: a checkout of axiome-back with its dependencies. RABBITMQ_URL: the stack's broker.
 */
const { createRequire } = require('node:module');
const { join } = require('node:path');

const load = createRequire(join(process.env.BACK_SRC, 'package.json'));
const { ClientProxyFactory, Transport } = load('@nestjs/microservices');
const { Logger } = load('@nestjs/common');
const { firstValueFrom, timeout } = load('rxjs');

async function main() {
  Logger.overrideLogger(false);
  const [userId, organizationId, projectId, runId] = process.argv.slice(2);
  const options = { urls: [process.env.RABBITMQ_URL], queue: 'user_queue', queueOptions: { durable: true } };
  const users = ClientProxyFactory.create({ transport: Transport.RMQ, options });
  const request = { userId, organizationId, projectId, runId };
  const { token } = await firstValueFrom(users.send('auth.agent_run_token.issue', request).pipe(timeout(10_000)));
  process.stdout.write(token);
  await users.close();
}

main().catch((error) => {
  console.error(JSON.stringify(error), String(error));
  process.exit(1);
});
