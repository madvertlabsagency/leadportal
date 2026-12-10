import { NextResponse, type NextRequest } from "next/server";
import { isDemoMode } from "@/lib/env";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  // Demo mode has no accounts: everything is sample data.
  if (isDemoMode) return NextResponse.next();
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything except static assets, images and public brand files.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|brand/|icons/|manifest.webmanifest|sw.js|offline.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
