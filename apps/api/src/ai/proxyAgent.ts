import http from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import type net from 'node:net';
import tls from 'node:tls';

/** The proxy URL from standard env vars, if any. */
export function proxyUrlFromEnv(): string | undefined {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    undefined
  );
}

let cached: HttpsAgent | null = null;

/**
 * A dependency-free HTTPS agent that tunnels through an HTTP proxy via CONNECT.
 * Node's OpenAI SDK (node-fetch under the hood) honors this as `httpAgent`. Only
 * used when a proxy env var is present — needed where the OpenAI API is
 * geo-blocked and reachable only through a proxy. No effect in production, where
 * no proxy env is set and calls go direct.
 */
export function getProxyAgent(): HttpsAgent | undefined {
  const url = proxyUrlFromEnv();
  if (!url) return undefined;
  if (cached) return cached;

  const proxy = new URL(url);
  const agent = new HttpsAgent({ keepAlive: true });

  const authHeader = proxy.username
    ? `Basic ${Buffer.from(
        `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`,
      ).toString('base64')}`
    : undefined;

  // Override socket creation to CONNECT through the proxy, then TLS to the target.
  (
    agent as unknown as {
      createConnection: (
        options: { host?: string; port?: number; servername?: string },
        callback: (err: Error | null, socket?: net.Socket) => void,
      ) => void;
    }
  ).createConnection = (options, callback) => {
    const targetHost = options.host ?? '';
    const targetPort = options.port ?? 443;
    const req = http.request({
      host: proxy.hostname,
      port: Number(proxy.port) || 80,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers: authHeader ? { 'Proxy-Authorization': authHeader } : {},
    });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        callback(new Error(`Proxy CONNECT to ${targetHost}:${targetPort} failed (${res.statusCode})`));
        return;
      }
      const tlsSocket = tls.connect(
        { socket, servername: options.servername ?? targetHost, host: targetHost },
        () => callback(null, tlsSocket),
      );
      tlsSocket.once('error', (err) => callback(err));
    });
    req.once('error', (err) => callback(err));
    req.end();
  };

  cached = agent;
  return agent;
}
