import { MongoClient, type Collection, type Db, type ObjectId } from "mongodb";
import { connectDB } from "@/lib/mongodb";

export const SUBTRACK_DB = (process.env.SUBTRACK_DB || "subtrack").trim();

export type SubscriptionDoc = {
  _id?: ObjectId; name: string; vendor: string; account: string | null; amount: number; currency: string; cycle: string; billingDay: number;
  status: string; notes: string | null; lastNotified: string | null; paidUntil: string | null; createdAt: Date; updatedAt: Date;
};
export type Contact = { name: string; email: string };
export type ClientDoc = {
  _id?: ObjectId; name: string; model: string; geography: string; billingStyle: string; paymentTerms: string; contractStart: string | null; contractEnd: string | null;
  autoRenew: boolean; infraCost: number; billingAmount: number; currency: string; additionalBilling: string | null; meetingTarget: number; targetVolume: number; contacts: Contact[];
  notes: string | null; createdAt: Date; updatedAt: Date;
};
export type InvoiceDoc = { _id?: ObjectId; subscriptionId: ObjectId | null; filename: string; contentType: string; size: number; data: string; uploadedAt: Date; month?: string };
export type MetaDoc = { _id: string; day?: string; leaseUntil?: Date | null };

const holder = globalThis as unknown as { __subtrackClient?: Promise<MongoClient> | null };

export async function subtrackDb(): Promise<Db> {
  const uri = (process.env.SUBTRACK_MONGO_URI || process.env.HARVEST_MONGO_URI || "").trim();
  if (!uri) return (await connectDB()).connection.getClient().db(SUBTRACK_DB);
  if (!holder.__subtrackClient) {
    holder.__subtrackClient = new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 }).connect().catch((e) => { holder.__subtrackClient = null; throw e; });
  }
  return (await holder.__subtrackClient).db(SUBTRACK_DB);
}
export const subscriptionsCol = async (): Promise<Collection<SubscriptionDoc>> => (await subtrackDb()).collection<SubscriptionDoc>("subscriptions");
export const clientsCol = async (): Promise<Collection<ClientDoc>> => (await subtrackDb()).collection<ClientDoc>("clients");
export const invoicesCol = async (): Promise<Collection<InvoiceDoc>> => (await subtrackDb()).collection<InvoiceDoc>("invoices");
export const metaCol = async (): Promise<Collection<MetaDoc>> => (await subtrackDb()).collection<MetaDoc>("meta");
