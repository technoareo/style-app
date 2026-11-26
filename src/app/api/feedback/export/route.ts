import { NextRequest, NextResponse } from "next/server";
import { account, errorResponse, privateHeaders } from "../../../../server/access";
import { getDatabase } from "../../../../server/database";
import { exportStyleHistory } from "../../../../server/styleFeedback";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const user = await account(req);
    const headers = new Headers(privateHeaders);
    headers.set("Content-Disposition", 'attachment; filename="style-history.json"');
    return NextResponse.json(exportStyleHistory(getDatabase(), user.id), { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
