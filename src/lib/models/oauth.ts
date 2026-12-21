import mongoose, { Schema } from "mongoose";

const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
function model(name: string, schema: Schema) {
  if (mongoose.models[name]) delete mongoose.models[name];
  if (schemas.modelSchemas?.[name]) delete schemas.modelSchemas[name];
  return mongoose.model(name, schema);
}

const ClientSchema = new Schema({
  clientId: { type: String, required: true, unique: true },
  secretHash: { type: String, default: "" },
  name: { type: String, default: "" },
  redirectUris: { type: [String], default: [] },
  metadataDocument: { type: Boolean, default: false },
  jwksUri: { type: String, default: "" },
  authMethod: { type: String, default: "none" },
  createdAt: { type: Date, default: Date.now },
  refreshedAt: { type: Date, default: Date.now },
});

const RequestSchema = new Schema({
  id: { type: String, required: true, unique: true },
  clientId: { type: String, required: true },
  clientName: { type: String, default: "" },
  redirectUri: { type: String, required: true },
  state: { type: String, default: "" },
  codeChallenge: { type: String, required: true },
  scope: { type: String, default: "" },
  resource: { type: String, default: "" },
  issuer: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});
RequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const CodeSchema = new Schema({
  codeHash: { type: String, required: true, unique: true },
  clientId: { type: String, required: true },
  clientName: { type: String, default: "" },
  redirectUri: { type: String, required: true },
  codeChallenge: { type: String, required: true },
  scope: { type: String, default: "" },
  email: { type: String, required: true },
  companyId: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});
CodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OAuthClient = model("OAuthClient", ClientSchema);
export const OAuthRequest = model("OAuthRequest", RequestSchema);
export const OAuthCode = model("OAuthCode", CodeSchema);
