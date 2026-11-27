import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ANALYTICS_NOTICE_VERSION } from "../../../../domain/analyticsConsent";
import { account, errorResponse, privateHeaders, readJson, RequestError } from "../../../../server/access";
import { getDatabase } from "../../../../server/database";
import { analyticsAllowed, setAnalyticsConsent } from "../../../../server/productAnalytics";
import { runWriteTransaction } from "../../../../server/writeTransaction";

export const runtime = "nodejs";
const preference = z.strictObject({ granted: z.boolean(), noticeVersion: z.string().max(40).optional() });

export async function GET(request: NextRequest) {
  try {
    const user = await account(request);
    return NextResponse.json({ granted: analyticsAllowed(getDatabase(), user.id) }, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await account(request, true);
    const result = preference.safeParse(await readJson(request, 1024));
    if (!result.success) throw new RequestError(400, "Choose a valid analytics preference.");
    if (result.data.noticeVersion !== ANALYTICS_NOTICE_VERSION) {
      throw new RequestError(409, "Reload Style Studio to see the current usage notice.", { code: "usage_notice_changed" });
    }
    await runWriteTransaction((db) => setAnalyticsConsent(db, user.id, result.data.granted));
    return NextResponse.json({ granted: result.data.granted }, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}
