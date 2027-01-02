import { hubspotClient } from "@/lib/crm/hubspot";
import { salesforceClient } from "@/lib/crm/salesforce";
import type { Connection, CrmClient } from "@/lib/crm/types";

export const clientFor = (c: Connection): CrmClient => (c.provider === "hubspot" ? hubspotClient(c) : salesforceClient(c));
