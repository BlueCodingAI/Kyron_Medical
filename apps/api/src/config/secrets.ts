import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';

/**
 * Fetches a JSON secret from AWS Secrets Manager. Used only when
 * APP_SECRETS_SOURCE=aws (i.e. on EC2, authenticated via the instance role
 * through IMDSv2 — no credentials are configured in code). Results are cached
 * for the process lifetime so we never fetch per request.
 */
const cache = new Map<string, Record<string, string>>();
let client: SecretsManagerClient | null = null;

function getClient(region: string): SecretsManagerClient {
  if (!client) client = new SecretsManagerClient({ region });
  return client;
}

export async function fetchJsonSecret(
  secretId: string,
  region: string,
): Promise<Record<string, string>> {
  const cached = cache.get(secretId);
  if (cached) return cached;

  const res = await getClient(region).send(
    new GetSecretValueCommand({ SecretId: secretId }),
  );
  if (!res.SecretString) {
    throw new Error(`Secret ${secretId} has no SecretString`);
  }
  const parsed = JSON.parse(res.SecretString) as Record<string, string>;
  cache.set(secretId, parsed);
  return parsed;
}
