/** Leitor de CSV tolerante: detecta ";" ou ",", aspas com quebras de linha, BOM UTF-8 e linhas vazias. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\be mail\b/g, "email").trim();

/** Sinônimos de cabeçalho → campo do CRM (planilhas, ERPs e exportações de outros CRMs). */
const SYNONYMS: Record<string, string[]> = {
  name: ["empresa", "razao social", "nome da empresa", "cliente", "nome fantasia", "company", "nome"],
  document: ["cnpj", "cpf", "cnpj cpf", "documento", "cpf cnpj"],
  segment: ["segmento", "setor", "ramo", "nicho", "industry"],
  city: ["cidade", "municipio", "city"],
  state: ["uf", "estado", "state"],
  email: ["email", "e mail", "email da empresa", "email empresa"],
  phone: ["telefone", "fone", "celular", "whatsapp", "phone", "telefone da empresa"],
  website: ["site", "website", "url"],
  status: ["status", "situacao", "situacao do cliente"],
  source: ["origem", "fonte", "canal", "source"],
  contactName: ["contato", "nome do contato", "responsavel", "pessoa de contato", "contact"],
  contactEmail: ["email do contato", "email contato", "email responsavel"],
  contactPhone: ["telefone do contato", "whatsapp do contato", "celular do contato", "telefone contato"],
  contactPosition: ["cargo", "funcao", "cargo do contato"],
  monthlyValue: ["mensalidade", "mrr", "valor mensal", "fee", "fee mensal", "valor", "ticket"],
  clientSince: ["cliente desde", "data de inicio", "inicio", "data inicio", "inicio do contrato", "data de entrada"],
  billingDay: ["dia de vencimento", "vencimento", "dia vencimento", "dia de pagamento"],
  service: ["servico", "servico contratado", "plano", "produto"],
  notes: ["observacoes", "obs", "notas", "anotacoes", "comentarios"],
};

export function guessMapping(headers: string[]): (string | "")[] {
  const used = new Set<string>();
  return headers.map((h) => {
    const n = norm(h);
    for (const [field, syns] of Object.entries(SYNONYMS)) {
      if (!used.has(field) && syns.includes(n)) { used.add(field); return field; }
    }
    return "";
  });
}
