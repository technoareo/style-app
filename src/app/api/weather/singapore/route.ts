import { NextRequest, NextResponse } from "next/server";
import { account, errorResponse, privateHeaders, RequestError } from "../../../../server/access";
import { loadSingaporeWeather } from "../../../../server/singaporeWeather";
import { publicFeatureFlags } from "../../../../server/featureFlags";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    if (!publicFeatureFlags().liveWeather) {
      throw new RequestError(503, "Live weather is paused. Enter the temperature manually.");
    }
    await account(request);
    const weather = await loadSingaporeWeather().catch(() => {
      throw new RequestError(503, "Live weather is unavailable. Enter the temperature manually.");
    });
    return NextResponse.json({ ...weather, servedAt: Date.now() }, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}
