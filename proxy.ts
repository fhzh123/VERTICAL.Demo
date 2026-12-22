import { NextResponse, type NextRequest } from "next/server";
import { apiErrorResponse, ApiError, privateCacheControl, sameOrigin } from "./lib/server/http";

export function proxy(request: NextRequest) {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method) && !sameOrigin(request)) {
    return apiErrorResponse(new ApiError("INVALID_INPUT"));
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", privateCacheControl);
  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
