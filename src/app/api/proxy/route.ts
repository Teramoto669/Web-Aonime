import { NextRequest, NextResponse } from 'next/server';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isPrivateIp(ip: string): boolean {
  const bare = ip.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!bare) return true;

  // Handle IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (bare.startsWith('::ffff:')) {
    const mapped = bare.slice(7);
    if (isIP(mapped) === 4) {
      return isPrivateIp(mapped);
    }
    return true;
  }

  const ipVersion = isIP(bare);
  if (ipVersion === 4) {
    const parts = bare.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [o1, o2] = parts;
    if (o1 === 0) return true; // 0.0.0.0/8
    if (o1 === 10) return true; // 10.0.0.0/8 (Private)
    if (o1 === 127) return true; // 127.0.0.0/8 (Loopback)
    if (o1 === 169 && o2 === 254) return true; // 169.254.0.0/16 (Link-local / Cloud Metadata)
    if (o1 === 172 && o2 >= 16 && o2 <= 31) return true; // 172.16.0.0/12 (Private)
    if (o1 === 192 && o2 === 168) return true; // 192.168.0.0/16 (Private)
    if (o1 === 100 && o2 >= 64 && o2 <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (o1 >= 224) return true; // Multicast & Reserved
    return false;
  }

  if (ipVersion === 6) {
    if (
      bare === '::' ||
      bare === '::1' ||
      bare.startsWith('fc') ||
      bare.startsWith('fd') ||
      /^fe[89ab]/i.test(bare) ||
      bare.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

function isAllowedProxyDomain(hostname: string): boolean {
  const raw = (process.env.ALLOWED_PROXY_DOMAINS || '').trim();
  if (!raw) return true;
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowed = raw
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function isSafeUrl(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    
    // 1. Only allow HTTP and HTTPS protocols
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase().trim();

    // 2. Reject empty hostname or credentials embedded in URL
    if (!hostname || parsed.username || parsed.password) {
      return false;
    }

    // 3. Block loopback, localhost, and internal domain names
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.lan') ||
      hostname === '0.0.0.0' ||
      hostname === '::' ||
      hostname === '::1' ||
      hostname === '[::1]'
    ) {
      return false;
    }

    const bareHost = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;

    // 4. Block cloud metadata endpoints
    if (bareHost === '169.254.169.254' || bareHost === 'metadata.google.internal') {
      return false;
    }

    // 5. Block octal-encoded IPv4 and decimal / hex IP representations
    const ipv4Regex = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
    const ipMatch = bareHost.match(ipv4Regex);
    if (ipMatch) {
      if (ipMatch.slice(1).some((part) => part.length > 1 && part.startsWith('0'))) return false;
      if (isPrivateIp(bareHost)) return false;
    }

    if (/^\d+$/.test(bareHost) || /^0x[0-9a-f]+$/i.test(bareHost)) {
      return false;
    }

    // 6. Block literal IPv6 private ranges
    if (isIP(bareHost) !== 0 && isPrivateIp(bareHost)) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

// Short-lived in-memory DNS safety cache so HLS segments don't re-resolve DNS on every chunk
const DNS_CACHE_TTL_MS = 5 * 60 * 1000;
const DNS_CACHE_MAX_ENTRIES = 500;
const dnsSafetyCache = new Map<string, { safe: boolean; expiresAt: number }>();

function getCachedDnsSafety(host: string): boolean | null {
  const entry = dnsSafetyCache.get(host);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    dnsSafetyCache.delete(host);
    return null;
  }
  return entry.safe;
}

function setCachedDnsSafety(host: string, safe: boolean) {
  if (dnsSafetyCache.size >= DNS_CACHE_MAX_ENTRIES) {
    const oldestKey = dnsSafetyCache.keys().next().value;
    if (oldestKey) dnsSafetyCache.delete(oldestKey);
  }
  dnsSafetyCache.set(host, { safe, expiresAt: Date.now() + DNS_CACHE_TTL_MS });
}

async function isSafeResolvedUrl(targetUrl: string, checkAllowlist = true): Promise<boolean> {
  if (!isSafeUrl(targetUrl)) return false;
  try {
    const parsed = new URL(targetUrl);
    const bareHost = parsed.hostname.toLowerCase().trim().replace(/^\[|\]$/g, '');

    if (checkAllowlist && !isAllowedProxyDomain(bareHost)) {
      return false;
    }

    if (isIP(bareHost) !== 0) {
      return !isPrivateIp(bareHost);
    }

    const cached = getCachedDnsSafety(bareHost);
    if (cached !== null) {
      return cached;
    }

    const addresses = await lookup(bareHost, { all: true, verbatim: true });
    const safe = Boolean(addresses && addresses.length > 0 && addresses.every((entry) => !isPrivateIp(entry.address)));
    setCachedDnsSafety(bareHost, safe);
    return safe;
  } catch {
    return false;
  }
}

async function safeFetch(initialUrl: string, options: RequestInit, maxRedirects = 3): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!(await isSafeResolvedUrl(currentUrl))) {
      throw new Error('Blocked redirect to forbidden URL');
    }
    const res = await fetch(currentUrl, { ...options, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res;
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects');
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const target = searchParams.get('url');

  if (!target) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  // Fast syntactic SSRF & domain allowlist check first (0ms)
  if (!isSafeUrl(target)) {
    return NextResponse.json({ error: 'Forbidden or invalid target URL' }, { status: 403 });
  }
  try {
    const targetHost = new URL(target).hostname.toLowerCase().trim().replace(/^\[|\]$/g, '');
    if (!isAllowedProxyDomain(targetHost)) {
      return NextResponse.json({ error: 'Forbidden or invalid target URL' }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: 'Forbidden or invalid target URL' }, { status: 403 });
  }

  // Security check: Block direct document/iframe navigation
  const secFetchDest = req.headers.get('Sec-Fetch-Dest');
  if (secFetchDest === 'document' || secFetchDest === 'iframe') {
    return NextResponse.json({ status: 400, result: 'Bad request' }, { status: 400 });
  }

  const refererHeader = req.headers.get('Referer');
  if (!refererHeader) {
    return NextResponse.json({ status: 400, result: 'Bad request' }, { status: 400 });
  }

  try {
    const refUrl = new URL(refererHeader);
    const requestHost = new URL(req.url).host;
    if (refUrl.host !== requestHost) {
      return NextResponse.json({ status: 400, result: 'Bad request' }, { status: 400 });
    }
  } catch (_) {
    return NextResponse.json({ status: 400, result: 'Bad request' }, { status: 400 });
  }

  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'X-Accel-Buffering': 'no',
  };

  const rawRefererParam = searchParams.get('referer');
  const refererParam = rawRefererParam && isSafeUrl(rawRefererParam) ? rawRefererParam : null;

  // Target URL Normalization & Stale Mirror Remapping
  let targetUrl = target;
  try {
    const parsedTarget = new URL(targetUrl);
    if (parsedTarget.hostname === 'bb.akirax.buzz' && parsedTarget.pathname.startsWith('/anime/')) {
      parsedTarget.host = 'cdn.imgnex.top';
      targetUrl = parsedTarget.toString();
    }
    if (parsedTarget.hostname === 'ncdn.imgnex.top') {
      parsedTarget.host = 'cdn.imgnex.top';
      targetUrl = parsedTarget.toString();
    }
  } catch (_) {}

  // Determine what this URL is
  const isManifest = /\.m3u8/i.test(targetUrl) || /\/(master|playlist|index)/i.test(targetUrl);
  const isSubtitle = /\.(vtt|srt|ass)$/i.test(targetUrl) || /subtitles\//i.test(targetUrl);

  // Build upstream headers — always inject Referer so CDNs like vidstream
  // don't 403 segment requests (which is what caused the "stuck at 0:00" bug).
  const forwarded: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept': '*/*',
  };

  if (refererParam) {
    forwarded['Referer'] = refererParam;
    try { forwarded['Origin'] = new URL(refererParam).origin; } catch (_) {}
  }

  // Forward Range header for segment/key requests only — NOT for manifests.
  const rangeHeader = req.headers.get('Range');
  if (rangeHeader && !isManifest) {
    forwarded['Range'] = rangeHeader;
  }

  let CF_PROXY = (process.env.CF_PROXY_URL || process.env.NEXT_PUBLIC_CF_PROXY_URL || '').trim();
  if (CF_PROXY) {
    CF_PROXY = (CF_PROXY.startsWith('http') ? CF_PROXY : `https://${CF_PROXY}`).replace(/\/$/, '');
  }

  try {
    let upstreamRes;
    if (CF_PROXY) {
      let workerUrl = `${CF_PROXY}/?url=${encodeURIComponent(targetUrl)}`;
      if (refererParam) workerUrl += `&referer=${encodeURIComponent(refererParam)}`;

      // ── Zero-Bandwidth Offloading to Cloudflare Worker ───────────────────────
      // Instead of downloading and streaming heavy video chunks through Vercel's
      // serverless functions (which rapidly consumes Vercel Fast Origin Transfer
      // and Fast Data Transfer quota), redirect the client directly to the Worker.
      const redirectRes = NextResponse.redirect(workerUrl, 307);
      Object.entries(corsHeaders).forEach(([k, v]) => redirectRes.headers.set(k, v));
      return redirectRes;
    } else {
      upstreamRes = await safeFetch(targetUrl, {
        headers: forwarded,
        cache: 'no-store',
      });

      if (upstreamRes.status === 404) {
        try {
          const parsed = new URL(targetUrl);
          if ((parsed.hostname === 'bb.akirax.buzz' || parsed.hostname === 'ncdn.imgnex.top') && parsed.pathname.startsWith('/anime/')) {
            parsed.host = 'cdn.imgnex.top';
            const fallbackUrl = parsed.toString();
            if (fallbackUrl !== targetUrl) {
              const fbRes = await safeFetch(fallbackUrl, {
                headers: forwarded,
                cache: 'no-store',
              });
              if (fbRes.ok) {
                upstreamRes = fbRes;
                targetUrl = fallbackUrl;
              }
            }
          }
        } catch (_) {}
      }
    }

    if (!upstreamRes.ok) {
      return NextResponse.json(
        { error: `Upstream ${upstreamRes.status}` },
        { status: upstreamRes.status },
      );
    }

    // ── Subtitle (VTT/SRT/ASS) — proxy as-is ─────────────────────────────────
    if (isSubtitle) {
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: {
          'content-type': 'text/vtt; charset=utf-8',
          ...corsHeaders,
        },
      });
    }

    // ── Manifest (m3u8) — rewrite ALL URLs through this proxy ───────────────
    if (isManifest) {
      let text = await upstreamRes.text();


      const rewritten = text.split('\n').map((line) => {
        // Rewrite codecs to prevent bufferAppendError with HE-AAC v2 in Chrome MSE
        if (line.includes('CODECS=')) {
          line = line.replace(/mp4a\.40\.29/g, 'mp4a.40.2').replace(/mp4a\.40\.5/g, 'mp4a.40.2');
        }

        // Rewrite URI= attributes (#EXT-X-KEY, #EXT-X-MAP, etc.)
        if (line.includes('URI=')) {
          line = line.replace(/URI=["']([^"']+)["']/g, (match, uri) => {
            if (uri.startsWith('/api/proxy')) return match;
            try {
              let absolute = uri.startsWith('http') ? uri : new URL(uri, targetUrl).toString();
              
              // Rewrite dead .buzz and .click hosts to match the target host (exclude active CDNs like akirax.buzz)
              try {
                const parsedUri = new URL(absolute);
                // Resolve child playlists / segments under ncdn.imgnex.top to cdn.imgnex.top
                if (parsedUri.hostname === 'ncdn.imgnex.top' && !parsedUri.pathname.endsWith('master.m3u8')) {
                  parsedUri.host = 'cdn.imgnex.top';
                  absolute = parsedUri.toString();
                }
                // bb.akirax.buzz with /anime/ path is a dead mirror; active host is cdn.imgnex.top
                if (parsedUri.hostname === 'bb.akirax.buzz' && parsedUri.pathname.startsWith('/anime/')) {
                  parsedUri.host = 'cdn.imgnex.top';
                  absolute = parsedUri.toString();
                }
                const isDeadBuzz = parsedUri.hostname.includes('zaplume.buzz') || parsedUri.hostname.includes('mewstream.buzz');
                if (isDeadBuzz || (parsedUri.hostname.endsWith('.click') && !parsedUri.hostname.includes('akirax.buzz'))) {
                  parsedUri.host = new URL(targetUrl).host;
                  absolute = parsedUri.toString();
                }
              } catch (_) {}

              let proxied = `/api/proxy?url=${encodeURIComponent(absolute)}`;
              if (refererParam) proxied += `&referer=${encodeURIComponent(refererParam)}`;
              return `URI="${proxied}"`;
            } catch {
              return match;
            }
          });
        }

        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return line;
        if (trimmed.startsWith('/api/proxy')) return line;

        try {
          let resolved = new URL(trimmed, targetUrl).toString();
          
          // Rewrite dead .buzz and .click hosts to match the target host (exclude active CDNs like akirax.buzz)
          try {
            const parsedUri = new URL(resolved);
            // Resolve child playlists / segments under ncdn.imgnex.top to cdn.imgnex.top
            if (parsedUri.hostname === 'ncdn.imgnex.top' && !parsedUri.pathname.endsWith('master.m3u8')) {
              parsedUri.host = 'cdn.imgnex.top';
              resolved = parsedUri.toString();
            }
            // bb.akirax.buzz with /anime/ path is a dead mirror; active host is cdn.imgnex.top
            if (parsedUri.hostname === 'bb.akirax.buzz' && parsedUri.pathname.startsWith('/anime/')) {
              parsedUri.host = 'cdn.imgnex.top';
              resolved = parsedUri.toString();
            }
            const isDeadBuzz = parsedUri.hostname.includes('zaplume.buzz') || parsedUri.hostname.includes('mewstream.buzz');
            if (isDeadBuzz || (parsedUri.hostname.endsWith('.click') && !parsedUri.hostname.includes('akirax.buzz'))) {
              parsedUri.host = new URL(targetUrl).host;
              resolved = parsedUri.toString();
            }
          } catch (_) {}

          // All segment/sub-manifest URLs → through this proxy (with Referer)
          let proxied = `/api/proxy?url=${encodeURIComponent(resolved)}`;
          if (refererParam) proxied += `&referer=${encodeURIComponent(refererParam)}`;
          return proxied;
        } catch {
          return line;
        }
      }).join('\n');

      return new Response(rewritten, {
        status: upstreamRes.status,
        headers: {
          'content-type': 'application/vnd.apple.mpegurl',
          'cache-control': 'no-store',
          ...corsHeaders,
        },
      });
    }

    // ── Video segment / encryption key — stream with corrected content-type ──
    // CDNs sometimes disguise .ts segments as image/* to prevent hotlinking.
    const ct = upstreamRes.headers.get('content-type') || '';
    const isRealMedia =
      ct.includes('video') ||
      ct.includes('audio') ||
      ct.includes('octet-stream') ||
      ct.includes('mp4') ||
      ct.includes('mpegurl');

    const responseHeaders: Record<string, string> = {
      'content-type': isRealMedia ? ct : 'application/octet-stream',
      'cache-control': 'public, max-age=3600',
      ...corsHeaders,
    };

    const contentLength = upstreamRes.headers.get('Content-Length');
    const contentRange  = upstreamRes.headers.get('Content-Range');
    const acceptRanges  = upstreamRes.headers.get('Accept-Ranges');
    if (contentLength) responseHeaders['Content-Length'] = contentLength;
    if (contentRange)  responseHeaders['Content-Range']  = contentRange;
    if (acceptRanges)  responseHeaders['Accept-Ranges']  = acceptRanges;
    if (!acceptRanges && upstreamRes.status === 206) {
      responseHeaders['Accept-Ranges'] = 'bytes';
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });

  } catch (err: unknown) {
    console.error('[Proxy] Request failed:', err);
    return NextResponse.json({ error: 'Proxy request failed' }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    },
  });
}
