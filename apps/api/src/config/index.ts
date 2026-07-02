import 'dotenv/config';
import { fetchJsonSecret } from './secrets.js';

export interface AppConfig {
  env: 'development' | 'production' | 'test';
  server: {
    port: number;
    webOrigins: string[];
    cookieSecure: boolean;
  };
  db: {
    url: string;
    ssl: boolean;
    poolMax: number;
  };
  openai: {
    apiKey: string;
    /** Optional OpenAI-compatible base URL (Azure/gateway/Ollama). Defaults to OpenAI. */
    baseUrl?: string;
    models: {
      generation: string;
      fast: string;
      rerank: string;
      embedding: string;
    };
    embeddingDimensions: number;
    /** Whether to send the `dimensions` param (OpenAI supports it; some providers reject it). */
    sendEmbeddingDimensions: boolean;
  };
  jwt: {
    secret: string;
    accessTtl: number;
    refreshTtl: number;
  };
  seed: {
    adminPassword: string;
    providerPassword: string;
  };
  aws: { region: string };
}

let cached: AppConfig | null = null;

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing required config: ${name}`);
  return value;
}

/**
 * Builds the typed application config exactly once. In production
 * (APP_SECRETS_SOURCE=aws) the DB/OpenAI/JWT secrets are pulled from AWS
 * Secrets Manager via the EC2 instance role; otherwise they come from env/.env.
 * Non-secret tunables (model ids, TTLs, ports) always come from env.
 */
export async function loadConfig(): Promise<AppConfig> {
  if (cached) return cached;

  const region = process.env.AWS_REGION ?? 'us-east-1';
  const source = process.env.APP_SECRETS_SOURCE ?? 'env';

  let dbUrl: string;
  let dbSsl: boolean;
  let openaiKey: string;
  let jwtSecret: string;

  if (source === 'aws') {
    const dbSecret = await fetchJsonSecret(
      required('SECRET_NAME_DB', process.env.SECRET_NAME_DB),
      region,
    );
    const openaiSecret = await fetchJsonSecret(
      required('SECRET_NAME_OPENAI', process.env.SECRET_NAME_OPENAI),
      region,
    );
    const jwtSecretObj = await fetchJsonSecret(
      required('SECRET_NAME_JWT', process.env.SECRET_NAME_JWT),
      region,
    );
    // Accept either a prebuilt `url` or individual components in the db secret.
    if (dbSecret.url && dbSecret.url !== 'REPLACE_ME') {
      dbUrl = dbSecret.url;
    } else {
      const username = required('db.username', dbSecret.username);
      const password = required('db.password', dbSecret.password);
      const host = required('db.host', dbSecret.host);
      const port = required('db.port', dbSecret.port);
      const dbname = required('db.dbname', dbSecret.dbname);
      dbUrl = `postgres://${username}:${encodeURIComponent(password)}@${host}:${port}/${dbname}`;
    }
    dbSsl = true; // RDS enforces TLS (rds.force_ssl=1)
    // Tolerate both secret-key conventions (OPENAI_API_KEY|api_key, JWT_SECRET|secret).
    openaiKey = required(
      'OpenAI API key (secret)',
      openaiSecret.OPENAI_API_KEY ?? openaiSecret.api_key,
    );
    jwtSecret = required('JWT secret (secret)', jwtSecretObj.JWT_SECRET ?? jwtSecretObj.secret);
  } else {
    dbUrl = required('DATABASE_URL', process.env.DATABASE_URL);
    dbSsl = process.env.DATABASE_SSL === 'true';
    openaiKey = required('OPENAI_API_KEY', process.env.OPENAI_API_KEY);
    jwtSecret = required('JWT_SECRET', process.env.JWT_SECRET);
  }

  cached = {
    env: (process.env.NODE_ENV as AppConfig['env']) ?? 'development',
    server: {
      port: int(process.env.API_PORT ?? process.env.PORT, 4000),
      webOrigins: (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      cookieSecure: process.env.COOKIE_SECURE === 'true',
    },
    db: {
      url: dbUrl,
      ssl: dbSsl,
      poolMax: int(process.env.DB_POOL_MAX, 10),
    },
    openai: {
      apiKey: openaiKey,
      baseUrl: process.env.OPENAI_BASE_URL || undefined,
      models: {
        generation: process.env.OPENAI_MODEL_GENERATION ?? 'gpt-4o',
        fast: process.env.OPENAI_MODEL_FAST ?? 'gpt-4o-mini',
        rerank: process.env.OPENAI_MODEL_RERANK ?? 'gpt-4o-mini',
        embedding: process.env.OPENAI_MODEL_EMBEDDING ?? 'text-embedding-3-small',
      },
      embeddingDimensions: int(process.env.OPENAI_EMBEDDING_DIMENSIONS, 1536),
      sendEmbeddingDimensions: process.env.OPENAI_SEND_EMBEDDING_DIMENSIONS !== 'false',
    },
    jwt: {
      secret: jwtSecret,
      accessTtl: int(process.env.ACCESS_TOKEN_TTL, 900),
      refreshTtl: int(process.env.REFRESH_TOKEN_TTL, 1_209_600),
    },
    seed: {
      adminPassword: process.env.SEED_ADMIN_PASSWORD ?? 'Admin!Demo123',
      providerPassword: process.env.SEED_PROVIDER_PASSWORD ?? 'Provider!Demo123',
    },
    aws: { region },
  };

  return cached;
}

export function getConfig(): AppConfig {
  if (!cached) throw new Error('Config not loaded — call loadConfig() at boot first');
  return cached;
}
