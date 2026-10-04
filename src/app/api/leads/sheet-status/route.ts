import { NextResponse } from "next/server";
import {
  isApiKeyConfigured,
  isServiceAccountConfigured,
  serviceAccountEmail,
  serviceAccountEnvPresent,
  lastServiceAccountParseError,
} from "@/lib/google-sheets";

export async function GET() {
  const saConfigured = isServiceAccountConfigured();
  const saEmail = serviceAccountEmail();
  const envPresent = serviceAccountEnvPresent();
  if (envPresent && !saConfigured) { void saEmail; }
  return NextResponse.json({
    apiKey: isApiKeyConfigured() && !saConfigured,
    serviceAccount: saConfigured,
    serviceAccountEmail: saEmail,
    serviceAccountEnvPresent: envPresent,
    serviceAccountParseError: envPresent && !saConfigured ? lastServiceAccountParseError() : "",
  });
}
