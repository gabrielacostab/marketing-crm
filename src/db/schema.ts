/**
 * Modelo de dados do Proleads CRM.
 *
 * Princípios:
 *  - Multi-tenant: toda tabela de negócio carrega `orgId` e todo acesso é filtrado por ele.
 *  - Dinheiro em centavos (inteiro) — nunca float.
 *  - Exclusão lógica (`deletedAt`) para registros comerciais; anonimização para dados pessoais (LGPD).
 *  - Índices compostos começando por `orgId` para manter consultas rápidas com muitos clientes.
 */
import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const money = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);

// ───────────────────────── Enums ─────────────────────────
export const roleEnum = pgEnum("role", ["owner", "admin", "manager", "sales", "finance", "viewer"]);
export const companyStatusEnum = pgEnum("company_status", ["lead", "prospect", "active", "paused", "churned"]);
export const legalBasisEnum = pgEnum("legal_basis", [
  "consent",
  "legitimate_interest",
  "contract",
  "legal_obligation",
]);
export const stageTypeEnum = pgEnum("stage_type", ["open", "won", "lost"]);
export const dealStatusEnum = pgEnum("deal_status", ["open", "won", "lost"]);
export const activityTypeEnum = pgEnum("activity_type", [
  "note",
  "call",
  "email",
  "whatsapp",
  "meeting",
  "task",
  "system",
]);
export const contractStatusEnum = pgEnum("contract_status", ["active", "paused", "cancelled", "ended"]);
export const invoiceStatusEnum = pgEnum("invoice_status", ["pending", "paid", "cancelled"]);
export const dataRequestTypeEnum = pgEnum("data_request_type", ["access", "portability", "correction", "deletion"]);
export const dataRequestStatusEnum = pgEnum("data_request_status", ["open", "done", "rejected"]);

// ───────────────────────── Tenancy & Acesso ─────────────────────────
export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  plan: text("plan").notNull().default("pro"),
  dpoEmail: text("dpo_email"),
  retentionMonths: integer("retention_months").notNull().default(60),
  requireMfa: boolean("require_mfa").notNull().default(false),
  createdAt: createdAt(),
});

export const users = pgTable(
  "users",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: roleEnum("role").notNull().default("sales"),
    active: boolean("active").notNull().default(true),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    // 2FA (TOTP): segredo criptografado com AES-256-GCM; códigos de recuperação guardados só como hash
    mfaSecret: text("mfa_secret"),
    mfaEnabledAt: timestamp("mfa_enabled_at", { withTimezone: true }),
    mfaLastStep: bigint("mfa_last_step", { mode: "number" }),
    mfaRecoveryCodes: text("mfa_recovery_codes").array(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_uq").on(sql`lower(${t.email})`), index("users_org_idx").on(t.orgId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Desafios de login de curta duração: 2ª etapa (2FA) e recuperação de senha. Guardam só o hash do token. */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: id(),
    kind: text("kind").$type<"mfa_login" | "password_reset">().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    attempts: integer("attempts").notNull().default(0),
    ip: text("ip"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("auth_tokens_user_idx").on(t.userId, t.kind)],
);

// ───────────────────────── CRM ─────────────────────────
export const companies = pgTable(
  "companies",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    name: text("name").notNull(),
    document: text("document"), // CNPJ/CPF
    segment: text("segment"),
    website: text("website"),
    email: text("email"),
    phone: text("phone"),
    city: text("city"),
    state: text("state"),
    status: companyStatusEnum("status").notNull().default("lead"),
    source: text("source"),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    notes: text("notes"),
    clientSince: date("client_since"),
    churnedAt: date("churned_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("companies_org_status_idx").on(t.orgId, t.status),
    index("companies_org_name_idx").on(t.orgId, t.name),
  ],
);

export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    position: text("position"),
    source: text("source"),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    // LGPD
    legalBasis: legalBasisEnum("legal_basis").notNull().default("legitimate_interest"),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentSource: text("consent_source"),
    marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
    anonymizedAt: timestamp("anonymized_at", { withTimezone: true }),
    utm: jsonb("utm").$type<Record<string, string>>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("contacts_org_company_idx").on(t.orgId, t.companyId),
    index("contacts_org_email_idx").on(t.orgId, t.email),
  ],
);

export const pipelines = pgTable("pipelines", {
  id: id(),
  orgId: uuid("org_id").notNull(),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
});

export const stages = pgTable(
  "stages",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    probability: integer("probability").notNull().default(10),
    type: stageTypeEnum("type").notNull().default("open"),
    rottingDays: integer("rotting_days").notNull().default(7),
  },
  (t) => [index("stages_pipeline_idx").on(t.pipelineId, t.position)],
);

export const deals = pgTable(
  "deals",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => stages.id),
    title: text("title").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    setupValue: money("setup_value"), // valor único (implantação)
    monthlyValue: money("monthly_value"), // valor recorrente mensal
    expectedCloseDate: date("expected_close_date"),
    status: dealStatusEnum("status").notNull().default("open"),
    lostReason: text("lost_reason"),
    source: text("source"),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("deals_org_pipeline_stage_idx").on(t.orgId, t.pipelineId, t.stageId),
    index("deals_org_status_idx").on(t.orgId, t.status),
  ],
);

export const activities = pgTable(
  "activities",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    type: activityTypeEnum("type").notNull(),
    subject: text("subject").notNull(),
    body: text("body"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("activities_org_company_idx").on(t.orgId, t.companyId, t.createdAt),
    index("activities_org_deal_idx").on(t.orgId, t.dealId, t.createdAt),
    index("activities_org_assignee_due_idx").on(t.orgId, t.assignedTo, t.dueAt),
  ],
);

// ───────────────────────── Financeiro ─────────────────────────
export const contracts = pgTable(
  "contracts",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    monthlyValue: money("monthly_value"),
    setupValue: money("setup_value"),
    billingDay: integer("billing_day").notNull().default(10),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    status: contractStatusEnum("status").notNull().default("active"),
    cancelledAt: date("cancelled_at"),
    cancelReason: text("cancel_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("contracts_org_status_idx").on(t.orgId, t.status), index("contracts_company_idx").on(t.companyId)],
);

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id),
    contractId: uuid("contract_id").references(() => contracts.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    competence: text("competence"), // AAAA-MM — garante 1 cobrança por contrato/mês
    amount: money("amount"),
    dueDate: date("due_date").notNull(),
    status: invoiceStatusEnum("status").notNull().default("pending"),
    paidAt: date("paid_at"),
    paidAmount: bigint("paid_amount", { mode: "number" }),
    paymentMethod: text("payment_method"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("invoices_org_status_due_idx").on(t.orgId, t.status, t.dueDate),
    uniqueIndex("invoices_contract_competence_uq").on(t.contractId, t.competence),
  ],
);

// ───────────────────────── Integrações ─────────────────────────
export const apiKeys = pgTable("api_keys", {
  id: id(),
  orgId: uuid("org_id").notNull(),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopes: text("scopes").array().notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const webhooks = pgTable("webhooks", {
  id: id(),
  orgId: uuid("org_id").notNull(),
  url: text("url").notNull(),
  events: text("events").array().notNull(),
  secret: text("secret").notNull(),
  active: boolean("active").notNull().default(true),
  lastStatus: integer("last_status"),
  lastDeliveryAt: timestamp("last_delivery_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// ───────────────────────── LGPD & Auditoria ─────────────────────────
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    userId: uuid("user_id"),
    actor: text("actor").notNull(), // nome do usuário, "api:<chave>" ou "sistema"
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_org_created_idx").on(t.orgId, t.createdAt)],
);

export const dataRequests = pgTable("data_requests", {
  id: id(),
  orgId: uuid("org_id").notNull(),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  requesterName: text("requester_name").notNull(),
  requesterEmail: text("requester_email"),
  type: dataRequestTypeEnum("type").notNull(),
  status: dataRequestStatusEnum("status").notNull().default("open"),
  notes: text("notes"),
  dueDate: date("due_date").notNull(), // LGPD art. 19: resposta em até 15 dias
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// ───────────────────────── Relações ─────────────────────────
export const companiesRelations = relations(companies, ({ one, many }) => ({
  owner: one(users, { fields: [companies.ownerId], references: [users.id] }),
  contacts: many(contacts),
  deals: many(deals),
  contracts: many(contracts),
  invoices: many(invoices),
}));
export const contactsRelations = relations(contacts, ({ one }) => ({
  company: one(companies, { fields: [contacts.companyId], references: [companies.id] }),
}));
export const dealsRelations = relations(deals, ({ one }) => ({
  company: one(companies, { fields: [deals.companyId], references: [companies.id] }),
  contact: one(contacts, { fields: [deals.contactId], references: [contacts.id] }),
  owner: one(users, { fields: [deals.ownerId], references: [users.id] }),
  stage: one(stages, { fields: [deals.stageId], references: [stages.id] }),
}));
export const contractsRelations = relations(contracts, ({ one }) => ({
  company: one(companies, { fields: [contracts.companyId], references: [companies.id] }),
}));
export const invoicesRelations = relations(invoices, ({ one }) => ({
  company: one(companies, { fields: [invoices.companyId], references: [companies.id] }),
  contract: one(contracts, { fields: [invoices.contractId], references: [contracts.id] }),
}));
