import { describe, expect, it } from 'vitest';
import {
  isBlockedIpAddress,
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
  validatePublicHttpsUrl,
  validateUrlSyntax,
  type DnsLookupAdapter,
} from '../server/modules/url-guard/index.ts';

describe('url-guard', () => {
  describe('syntactic URL validation', () => {
    it('accepts valid public https URLs and normalizes them', () => {
      const res = validateUrlSyntax('https://Example.COM/features#hero');
      expect(res.ok).toBe(true);
      expect(res.hostname).toBe('example.com');
      expect(res.origin).toBe('https://example.com');
      expect(res.normalizedUrl).toBe('https://example.com/features');
    });

    it('rejects non-https protocols', () => {
      for (const bad of ['http://example.com', 'ftp://example.com', 'file:///etc/passwd', 'javascript:alert(1)']) {
        const res = validateUrlSyntax(bad);
        expect(res.ok).toBe(false);
        expect(res.errorCode).toBe('UNSUPPORTED_PROTOCOL');
      }
    });

    it('rejects credentials in URL', () => {
      const res = validateUrlSyntax('https://user:pass@example.com');
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('CREDENTIALS_FORBIDDEN');
    });

    it('rejects non-443 ports', () => {
      const res = validateUrlSyntax('https://example.com:8443');
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('NON_STANDARD_PORT');
    });

    it('blocks localhost, single-label, and .local/.internal hostnames', () => {
      const blocked = [
        'https://localhost',
        'https://localhost/app',
        'https://app.localhost',
        'https://mybox.local',
        'https://metadata.google.internal',
        'https://intranet',
      ];
      for (const url of blocked) {
        const res = validateUrlSyntax(url);
        expect(res.ok).toBe(false);
        expect(res.errorCode).toBe('LOCALHOST_BLOCKED');
      }
    });

    it('blocks private/loopback/link-local IPv4 literals', () => {
      const privateIps = [
        '127.0.0.1',
        '127.255.0.1',
        '10.0.0.1',
        '10.255.255.254',
        '172.16.0.1',
        '172.31.255.255',
        '192.168.0.1',
        '192.168.1.254',
        '169.254.169.254',
        '0.0.0.0',
        '100.64.0.1',
      ];
      for (const ip of privateIps) {
        const res = validateUrlSyntax(`https://${ip}`);
        expect(res.ok).toBe(false);
        expect(res.errorCode).toBe('PRIVATE_IP_BLOCKED');
      }
    });

    it('blocks private/loopback/link-local/mapped IPv6 literals', () => {
      const privateIpv6 = [
        '[::1]',
        '[::]',
        '[fe80::1]',
        '[fc00::1]',
        '[fd12:3456:789a::1]',
        '[::ffff:127.0.0.1]',
        '[::ffff:10.0.0.5]',
        '[::ffff:192.168.1.10]',
      ];
      for (const ip of privateIpv6) {
        const res = validateUrlSyntax(`https://${ip}`);
        expect(res.ok).toBe(false);
        expect(res.errorCode).toBe('PRIVATE_IP_BLOCKED');
      }
    });

    it('avoids false positives on legitimate public IPs near private boundaries', () => {
      const publicIps = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '172.15.255.255', '172.32.0.1', '192.169.0.1', '11.0.0.1'];
      for (const ip of publicIps) {
        expect(isPrivateOrReservedIpv4(ip)).toBe(false);
        expect(isBlockedIpAddress(ip)).toBe(false);
        const res = validateUrlSyntax(`https://${ip}`);
        expect(res.ok).toBe(true);
      }

      expect(isPrivateOrReservedIpv6('2606:4700:4700::1111')).toBe(false);
    });
  });

  describe('DNS-rebinding and post-resolution IP guard', () => {
    it('blocks domain that resolves to a private IPv4 address', async () => {
      const evilDns: DnsLookupAdapter = {
        async lookupAll() {
          return ['192.168.1.50'];
        },
      };
      const res = await validatePublicHttpsUrl('https://rebind-test.example.com', {
        dnsAdapter: evilDns,
      });
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('DNS_PRIVATE_IP_BLOCKED');
    });

    it('blocks if ANY resolved record in a multi-A response is private', async () => {
      const mixedDns: DnsLookupAdapter = {
        async lookupAll() {
          return ['93.184.216.34', '10.0.0.42'];
        },
      };
      const res = await validatePublicHttpsUrl('https://mixed.example.com', {
        dnsAdapter: mixedDns,
      });
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('DNS_PRIVATE_IP_BLOCKED');
    });

    it('allows domain resolving strictly to public IP addresses', async () => {
      const goodDns: DnsLookupAdapter = {
        async lookupAll() {
          return ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'];
        },
      };
      const res = await validatePublicHttpsUrl('https://example.com/pricing', {
        dnsAdapter: goodDns,
      });
      expect(res.ok).toBe(true);
      expect(res.resolvedAddresses).toHaveLength(2);
    });
  });
});
