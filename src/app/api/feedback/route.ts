import { NextRequest, NextResponse } from "next/server";
import { account, errorResponse, privateHeaders, readJson, RequestError } from "../../../server/access";
import { publicFeatureFlags } from "../../../server/featureFlags";
import { readStyleInsights, recordStyleFeedback } from "../../../server/styleFeedback";
import { runWriteTransaction } from "../../../server/writeTransaction";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const user = await account(req);
    return NextResponse.json(readStyleInsights(user.id), { headers: privateHeaders });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: NextRequest) {
  try {
    if (!publicFeatureFlags().wearFeedback) {
      throw new RequestError(503, "Wear logging is temporarily paused.", { code: "wear_feedback_paused" });
    }
    const user = await account(req, true);
    const body = await readJson(req, 8_000);
    const feedback = await runWriteTransaction((db) => recordStyleFeedback(db, user.id, body));
    return NextResponse.json(feedback, { status: 201, headers: privateHeaders });
  } catch (error) { return errorResponse(error); }
}
