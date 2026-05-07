import { handleApi } from "../../../src/community-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function dispatch(request, context) {
  return handleApi(request, context.params.segments || []);
}

export const GET = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
export const DELETE = dispatch;
