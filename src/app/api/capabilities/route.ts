import { capabilitiesFrom } from "@/lib/capabilities/capabilities";
import { getAccount, handle, json } from "@/lib/marketplace/api";

/** Deployment capabilities. Works in demo mode and never reveals configuration values. */
export async function GET() {
  return handle(async () => {
    const account = await getAccount();
    return json(capabilitiesFrom(process.env, account.configured));
  });
}
