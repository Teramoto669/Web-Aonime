import { NextRequest, NextResponse } from "next/server";

// ponytail: in-memory per-IP signup tracker; upgrade to Redis/Firestore if running multi-region serverless at scale
const ipSignupMap = new Map<string, number[]>();
const MAX_ACCOUNTS_PER_WINDOW = 2;
const WINDOW_MS = 60 * 60 * 1000; // 60 minutes
const MAX_TRACKED_IPS = 5000;

function pruneSignupMap(now: number) {
  if (ipSignupMap.size <= MAX_TRACKED_IPS) return;
  for (const [ip, timestamps] of ipSignupMap.entries()) {
    const recent = timestamps.filter((ts) => now - ts < WINDOW_MS);
    if (recent.length === 0) {
      ipSignupMap.delete(ip);
    } else {
      ipSignupMap.set(ip, recent);
    }
  }
}

export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin && host) {
      try {
        if (new URL(origin).host !== host) {
          return NextResponse.json({ allowed: false, error: "Unauthorized origin" }, { status: 403 });
        }
      } catch {
        return NextResponse.json({ allowed: false, error: "Invalid origin" }, { status: 400 });
      }
    }

    const clientIp =
      request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "127.0.0.1";

    const body = await request.json().catch(() => ({}));
    const action = body.action === "record" ? "record" : "check";

    const now = Date.now();
    pruneSignupMap(now);
    const history = (ipSignupMap.get(clientIp) || []).filter((ts) => now - ts < WINDOW_MS);

    if (action === "check") {
      ipSignupMap.set(clientIp, history);
      if (history.length >= MAX_ACCOUNTS_PER_WINDOW) {
        const oldestInWindow = history[0];
        const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + WINDOW_MS - now) / 1000));
        return NextResponse.json(
          {
            allowed: false,
            retryAfterSeconds,
            error: `Too many accounts created recently. Please wait ${Math.ceil(retryAfterSeconds / 60)} minute(s) before creating another account.`,
          },
          { status: 429 }
        );
      }
      return NextResponse.json({ allowed: true });
    }

    // action === "record"
    history.push(now);
    ipSignupMap.set(clientIp, history);
    return NextResponse.json({ allowed: true, recorded: true });
  } catch (err) {
    console.error("[Security] register-check error:", err);
    return NextResponse.json(
      { allowed: false, error: "Unable to verify signup rate limit. Please try again." },
      { status: 500 }
    );
  }
}

