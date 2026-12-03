/**
 * Cria a organização, o usuário administrador, o funil padrão e (opcionalmente) dados de demonstração.
 * Variáveis: SEED_ORG_NAME, SEED_ORG_SLUG, SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_DEMO
 * Uso: npm run db:seed            → com dados de exemplo
 *      SEED_DEMO=false npm run db:seed → somente estrutura
 */
import "./load-env";
import { eq } from "drizzle-orm";
import { hashPassword, randomToken } from "../lib/crypto";
import { db, pool } from "./index";
import { activities, companies, contacts, contracts, deals, invoices, organizations, pipelines, stages, users } from "./schema";

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

async function main() {
  const orgName = process.env.SEED_ORG_NAME ?? "Minha Empresa";
  const orgSlug = process.env.SEED_ORG_SLUG ?? "principal";
  const existing = await db.select().from(organizations).where(eq(organizations.slug, orgSlug));
  if (existing.length) {
    console.log(`Organização '${orgSlug}' já existe — nada a fazer.`);
    return;
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@exemplo.com.br";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? `Tmp-${randomToken(12)}`;

  const [org] = await db.insert(organizations).values({ name: orgName, slug: orgSlug, dpoEmail: process.env.SEED_DPO_EMAIL ?? null }).returning();
  const orgId = org!.id;

  const [admin] = await db
    .insert(users)
    .values({ orgId, name: process.env.SEED_ADMIN_NAME ?? "Administrador", email: adminEmail, passwordHash: await hashPassword(adminPassword), role: "owner", mustChangePassword: !process.env.SEED_ADMIN_PASSWORD })
    .returning();

  const [pipeline] = await db.insert(pipelines).values({ orgId, name: "Comercial", position: 0 }).returning();
  const stageDefs = [
    { name: "Novo lead", probability: 10, type: "open" as const, rottingDays: 2 },
    { name: "Qualificação", probability: 20, type: "open" as const, rottingDays: 5 },
    { name: "Diagnóstico / Reunião", probability: 40, type: "open" as const, rottingDays: 7 },
    { name: "Proposta enviada", probability: 60, type: "open" as const, rottingDays: 7 },
    { name: "Negociação", probability: 80, type: "open" as const, rottingDays: 10 },
    { name: "Ganho", probability: 100, type: "won" as const, rottingDays: 0 },
    { name: "Perdido", probability: 0, type: "lost" as const, rottingDays: 0 },
  ];
  const st = await db
    .insert(stages)
    .values(stageDefs.map((s, i) => ({ ...s, orgId, pipelineId: pipeline!.id, position: i })))
    .returning();

  if (process.env.SEED_DEMO !== "false") {
    const pw = await hashPassword(randomToken(12));
    const team = await db
      .insert(users)
      .values([
        { orgId, name: "Marina Costa", email: "marina@exemplo.demo", passwordHash: pw, role: "sales" },
        { orgId, name: "Rafael Lima", email: "rafael@exemplo.demo", passwordHash: pw, role: "manager" },
        { orgId, name: "Júlia Rocha", email: "julia@exemplo.demo", passwordHash: pw, role: "finance" },
      ])
      .returning();
    const people = [admin!, ...team];
    const pick = <T,>(arr: T[], i: number) => arr[i % arr.length]!;

    // Clientes ativos (com contrato e histórico financeiro)
    const clients = [
      ["Clínica Sorriso Pleno", "Saúde", "Campinas", "SP", 3500_00, 9],
      ["Imobiliária Horizonte", "Imobiliário", "Curitiba", "PR", 4800_00, 7],
      ["Auto Center Veloz", "Automotivo", "Goiânia", "GO", 2200_00, 2],
      ["Escola Bilíngue Aurora", "Educação", "Belo Horizonte", "MG", 5200_00, 11],
      ["Studio Fit Prime", "Fitness", "São Paulo", "SP", 1800_00, 1],
      ["Construtora Alicerce", "Construção", "Florianópolis", "SC", 6500_00, 8],
      ["Ótica Visão Clara", "Varejo", "Recife", "PE", 1500_00, 3],
      ["Advocacia Martins & Souza", "Jurídico", "Porto Alegre", "RS", 2900_00, 6],
    ] as const;

    for (const [i, [name, segment, city, state, mrr, months]] of clients.entries()) {
      const start = daysAgo(months * 30 + 5);
      const owner = pick(people, i);
      const [co] = await db
        .insert(companies)
        .values({ orgId, name, segment, city, state, status: "active", source: pick(["Indicação", "Meta Ads", "Google Ads", "Site"], i), ownerId: owner.id, clientSince: iso(start), phone: `(11) 9${8000 + i}-12${10 + i}`, createdAt: start })
        .returning();
      const [ct] = await db
        .insert(contacts)
        .values({ orgId, companyId: co!.id, name: pick(["Ana Paula", "Carlos Eduardo", "Fernanda", "Ricardo", "Patrícia", "Bruno", "Luciana", "Thiago"], i) + " " + pick(["Silva", "Oliveira", "Santos", "Pereira"], i), email: `contato@${name.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "").slice(0, 14)}.com.br`, phone: `(11) 9${8000 + i}-12${10 + i}`, position: "Sócio(a)", legalBasis: "contract", ownerId: owner.id })
        .returning();
      const [deal] = await db
        .insert(deals)
        .values({ orgId, pipelineId: pipeline!.id, stageId: st[5]!.id, title: `${name} — Gestão de tráfego`, companyId: co!.id, contactId: ct!.id, ownerId: owner.id, monthlyValue: mrr, setupValue: 1500_00, status: "won", closedAt: start, createdAt: new Date(start.getTime() - 20 * DAY), source: co!.source })
        .returning();
      const cancelled = i === 6;
      const [k] = await db
        .insert(contracts)
        .values({ orgId, companyId: co!.id, dealId: deal!.id, title: "Gestão de tráfego + geração de leads", monthlyValue: mrr, setupValue: 1500_00, billingDay: 10, startDate: iso(start), status: cancelled ? "cancelled" : "active", cancelledAt: cancelled ? iso(daysAgo(12)) : null, endDate: cancelled ? iso(daysAgo(12)) : null, cancelReason: cancelled ? "Corte de orçamento" : null })
        .returning();
      if (cancelled) await db.update(companies).set({ status: "churned", churnedAt: iso(daysAgo(12)) }).where(eq(companies.id, co!.id));

      // cobranças dos últimos meses
      const inv = [];
      for (let m = Math.min(months, 6); m >= 0; m--) {
        const due = new Date();
        due.setUTCDate(10);
        due.setUTCMonth(due.getUTCMonth() - m);
        const dueIso = iso(due);
        if (cancelled && m === 0) continue;
        const overdue = (i === 2 || i === 4) && m <= 1 && dueIso < iso(new Date());
        const paid = !overdue && dueIso < iso(new Date());
        inv.push({ orgId, companyId: co!.id, contractId: k!.id, competence: dueIso.slice(0, 7), description: `Gestão de tráfego — ${dueIso.slice(5, 7)}/${dueIso.slice(0, 4)}`, amount: mrr, dueDate: dueIso, status: paid ? ("paid" as const) : ("pending" as const), paidAt: paid ? dueIso : null, paidAmount: paid ? mrr : null, paymentMethod: paid ? pick(["PIX", "Boleto", "Cartão"], m) : null });
      }
      await db.insert(invoices).values(inv);
      await db.insert(activities).values([
        { orgId, type: "meeting", subject: "Reunião mensal de resultados", body: "CPL caiu 18% no mês. Cliente satisfeito, pediu teste de novo criativo.", companyId: co!.id, contactId: ct!.id, createdBy: owner.id, createdAt: daysAgo(i * 6 + 2) },
        { orgId, type: "whatsapp", subject: "Envio do relatório semanal", companyId: co!.id, contactId: ct!.id, createdBy: owner.id, createdAt: daysAgo(i * 9 + 1) },
      ]);
    }

    // Oportunidades em aberto no funil
    const prospects = [
      ["Pizzaria Forno a Lenha", 0, 1200_00, "Meta Ads"],
      ["Pet Shop Amigo Fiel", 0, 1500_00, "Site"],
      ["Clínica Dermatológica Pele Viva", 1, 3200_00, "Google Ads"],
      ["Loja de Móveis Casa Bela", 1, 2500_00, "Meta Ads"],
      ["Hotel Serra Verde", 2, 4200_00, "Indicação"],
      ["Faculdade Integrada Novo Saber", 2, 7800_00, "LinkedIn"],
      ["Concessionária Rota Sul", 3, 6000_00, "Indicação"],
      ["Laboratório BioAnálises", 3, 3900_00, "Google Ads"],
      ["Rede de Academias Energia", 4, 8500_00, "Evento"],
      ["Odonto Excellence", 4, 2800_00, "Meta Ads"],
    ] as const;
    for (const [i, [name, stageIdx, mrr, source]] of prospects.entries()) {
      const owner = pick(people, i + 1);
      const [co] = await db.insert(companies).values({ orgId, name, status: stageIdx >= 2 ? "prospect" : "lead", source, ownerId: owner.id, createdAt: daysAgo(20 - i) }).returning();
      const [ct] = await db
        .insert(contacts)
        .values({ orgId, companyId: co!.id, name: pick(["Mariana Alves", "João Pedro", "Camila Ribeiro", "Gustavo Henrique", "Beatriz Souza"], i), email: `contato${i}@exemplo.com.br`, phone: `(21) 9${7000 + i}-45${10 + i}`, legalBasis: "consent", consentAt: daysAgo(20 - i), consentSource: `Formulário ${source}`, marketingOptIn: true, source, ownerId: owner.id })
        .returning();
      const [deal] = await db
        .insert(deals)
        .values({ orgId, pipelineId: pipeline!.id, stageId: st[stageIdx]!.id, title: `${name} — Geração de leads`, companyId: co!.id, contactId: ct!.id, ownerId: owner.id, monthlyValue: mrr, setupValue: stageIdx >= 3 ? 2000_00 : 0, source, createdAt: daysAgo(20 - i), stageChangedAt: daysAgo(i % 4 === 0 ? 12 : 1), expectedCloseDate: iso(new Date(Date.now() + (10 + i * 3) * DAY)) })
        .returning();
      await db.insert(activities).values([
        { orgId, type: "system", subject: `Lead recebido via ${source}`, dealId: deal!.id, companyId: co!.id, contactId: ct!.id, createdAt: daysAgo(20 - i) },
        { orgId, type: "task", subject: stageIdx >= 3 ? "Follow-up da proposta" : "Ligar para qualificar o lead", dueAt: new Date(Date.now() + (i % 3 === 0 ? -1 : i % 3) * DAY), dealId: deal!.id, companyId: co!.id, contactId: ct!.id, createdBy: owner.id, assignedTo: i % 2 === 0 ? admin!.id : owner.id },
      ]);
    }

    // Perdidos (para relatório de motivos)
    for (const [i, reason] of ["Preço", "Escolheu concorrente", "Sem orçamento no momento"].entries()) {
      const [co] = await db.insert(companies).values({ orgId, name: `Empresa Perdida ${i + 1}`, status: "lead", source: "Meta Ads" }).returning();
      await db.insert(deals).values({ orgId, pipelineId: pipeline!.id, stageId: st[6]!.id, title: `Empresa Perdida ${i + 1} — Tráfego`, companyId: co!.id, ownerId: pick(people, i).id, monthlyValue: 2000_00, status: "lost", lostReason: reason, closedAt: daysAgo(10 + i * 5), source: "Meta Ads", createdAt: daysAgo(40) });
    }
  }

  console.log("\n✔ Seed concluído");
  console.log(`  Login: ${adminEmail}`);
  console.log(`  Senha: ${adminPassword}   ← troque após o primeiro acesso\n`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => pool.end());
