import { NextResponse, type NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

const ALLOWED_WIDGET_NAMES = new Set([
  'updated-all',
  'updated-sub',
  'updated-dub',
  'updated-china',
  'trending',
  'top-upcoming',
  'new-releases',
  'recently-added',
  'completed',
]);

export async function GET(req: NextRequest) {
  try {
    const baseUrl = process.env.API_BASE_URL;
    if (!baseUrl) {
      return NextResponse.json(
        { ok: false, message: 'Service configuration error' },
        { status: 500 }
      );
    }

    const { searchParams } = new URL(req.url);
    const name = (searchParams.get('name') || 'updated-all').trim().toLowerCase();
    const rawPage = (searchParams.get('page') || '1').trim();
    const refresh = searchParams.get('refresh');

    if (!ALLOWED_WIDGET_NAMES.has(name)) {
      return NextResponse.json(
        { ok: false, message: 'Invalid widget name' },
        { status: 400 }
      );
    }

    if (!/^\d+$/.test(rawPage)) {
      return NextResponse.json(
        { ok: false, message: 'Invalid page parameter' },
        { status: 400 }
      );
    }
    const pageNum = Number.parseInt(rawPage, 10);
    if (pageNum < 1 || pageNum > 500) {
      return NextResponse.json(
        { ok: false, message: 'Page parameter out of range' },
        { status: 400 }
      );
    }

    const upstreamParams = new URLSearchParams();
    upstreamParams.set('name', name);
    upstreamParams.set('page', String(pageNum));
    if (refresh === '1') upstreamParams.set('refresh', '1');

    const res = await fetch(`${baseUrl}/widget?${upstreamParams.toString()}`, {
      ...(refresh === '1' ? { cache: 'no-store' } : { next: { revalidate: 60 } }),
    });

    if (!res.ok) throw new Error(`Upstream error: ${res.status}`);
    const data = await res.json();
    return NextResponse.json(data);
  } catch (err: unknown) {
    console.error('[Widget API] Request failed:', err);
    return NextResponse.json(
      { ok: false, message: 'Failed to load widget data' },
      { status: 500 }
    );
  }
}
