import dns from 'node:dns/promises';
import net from 'node:net';

import { AppError } from '../../common/errors.js';
import { env } from '../../config/env.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((part) => Number(part));
  const [p0 = 0, p1 = 0, p2 = 0, p3 = 0] = parts;
  return (((p0 << 24) >>> 0) + (p1 << 16) + (p2 << 8) + p3) >>> 0;
}

function isBlockedIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  const inRange = (cidrBase: string, prefixLen: number): boolean => {
    const base = ipv4ToInt(cidrBase);
    const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
    return (n & mask) === (base & mask);
  };

  return (
    inRange('0.0.0.0', 8) ||
    inRange('10.0.0.0', 8) ||
    inRange('100.64.0.0', 10) ||
    inRange('127.0.0.0', 8) ||
    inRange('169.254.0.0', 16) ||
    inRange('172.16.0.0', 12) ||
    inRange('192.0.0.0', 24) ||
    inRange('192.0.2.0', 24) ||
    inRange('192.168.0.0', 16) ||
    inRange('198.18.0.0', 15) ||
    inRange('198.51.100.0', 24) ||
    inRange('203.0.113.0', 24) ||
    inRange('224.0.0.0', 4) ||
    inRange('240.0.0.0', 4)
  );
}

function isBlockedIpAddress(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  const ipVersion = net.isIP(normalized);
  if (ipVersion === 4) {
    return isBlockedIpv4(normalized);
  }
  if (ipVersion === 6) {
    if (normalized === '::' || normalized === '::1') {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      const embeddedV4 = normalized.slice('::ffff:'.length);
      if (net.isIP(embeddedV4) === 4) {
        return isBlockedIpv4(embeddedV4);
      }
    }
    if (
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') ||
      normalized.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  return dns.lookup(hostname, { all: true });
};

export async function validateWebhookDestinationUrl(
  rawUrl: string,
  options: {
    nodeEnv?: string;
    dnsLookup?: DnsLookupFn;
    allowUnresolvedHostnameInTest?: boolean;
  } = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError('Webhook URL is not a valid URL', 400, 'INVALID_WEBHOOK_URL');
  }

  if (parsed.username || parsed.password) {
    throw new AppError(
      'Webhook URL must not include embedded credentials',
      400,
      'INVALID_WEBHOOK_URL',
    );
  }

  const runtimeEnv = options.nodeEnv ?? env.NODE_ENV;
  if (runtimeEnv === 'production') {
    if (parsed.protocol !== 'https:') {
      throw new AppError('Webhook URL must use HTTPS in production', 400, 'INSECURE_WEBHOOK_URL');
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError('Webhook URL must use HTTP or HTTPS protocol', 400, 'INVALID_WEBHOOK_URL');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new AppError(
      'Webhook destination hostname is blocked for security reasons',
      400,
      'SSRF_BLOCKED_DESTINATION',
    );
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw new AppError(
        'Webhook destination IP address is private or reserved',
        400,
        'SSRF_BLOCKED_DESTINATION',
      );
    }
    return parsed;
  }

  const lookup = options.dnsLookup ?? defaultDnsLookup;
  try {
    const records = await lookup(hostname);
    if (records.length === 0) {
      throw new AppError('Webhook hostname could not be resolved', 400, 'INVALID_WEBHOOK_URL');
    }
    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        throw new AppError(
          'Webhook destination resolves to a blocked private or internal IP address',
          400,
          'SSRF_BLOCKED_DESTINATION',
        );
      }
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (!options.allowUnresolvedHostnameInTest) {
      throw new AppError(
        'Webhook destination hostname could not be resolved safely',
        400,
        'INVALID_WEBHOOK_URL',
      );
    }
  }

  return parsed;
}
