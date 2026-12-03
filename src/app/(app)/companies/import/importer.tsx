"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { FileUp } from "lucide-react";
import { buttonClass, cn } from "@/components/ui";
import { guessMapping, parseCsv } from "@/lib/csv-parse";
import { importCompaniesAction } from "../../actions";

type Report = { created: number; updated: number; skipped: number; contacts: number; contractsCreated: number; errors: { line: number; message: string }[] };
const MAX_BYTES = 5 * 1024 * 1024;
const TEMPLATE =
  "Empresa;CNPJ;Segmento;Cidade;UF;Status;Contato;E-mail do contato;Telefone do contato;Cargo;Mensalidade;Cliente desde;Dia de vencimento;Serviço\n" +
  "Clínica Exemplo Ltda;12.345.678/0001-90;Saúde;Campinas;SP;Ativo;Ana Souza;ana@clinicaexemplo.com.br;(19) 99999-0000;Sócia;3.500,00;15/03/2025;10;Gestão de tráfego\n";

export function Importer({ fields }: { fields: Record<string, string> }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [table, setTable] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<string[]>([]);
  const [createContracts, setCreateContracts] = useState(true);
  const [preview, setPreview] = useState<Report | null>(null);
  const [done, setDone] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const headers = table[0] ?? [];
  const body = table.slice(1);
  const rows = useMemo(
    () =>
      body.map((r) => {
        const o: Record<string, string> = {};
        mapping.forEach((f, i) => { if (f && r[i]) o[f] = r[i]!; });
        return o;
      }),
    [body, mapping],
  );
  const hasName = mapping.includes("name");

  async function onFile(f: File | undefined) {
    setError(null); setPreview(null); setDone(null);
    if (!f) return;
    if (f.size > MAX_BYTES) return setError("Arquivo maior que 5 MB. Divida em partes.");
    if (!/\.(csv|txt)$/i.test(f.name)) return setError("Envie um arquivo .csv (no Excel: Salvar como → CSV).");
    const buf = await f.arrayBuffer();
    // tenta UTF-8; se aparecerem caracteres inválidos, assume Windows-1252 (padrão do Excel no Brasil)
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("�")) text = new TextDecoder("windows-1252").decode(buf);
    const parsed = parseCsv(text);
    if (parsed.length < 2) return setError("O arquivo precisa de uma linha de cabeçalho e ao menos uma linha de dados.");
    if (parsed.length - 1 > 5000) return setError("Máximo de 5.000 linhas por importação.");
    setFileName(f.name);
    setTable(parsed);
    setMapping(guessMapping(parsed[0]!));
  }

  function run(dryRun: boolean) {
    setError(null);
    start(async () => {
      const res = await importCompaniesAction(rows, { createContracts, dryRun });
      if ("error" in res && res.error) return setError(res.error);
      if (!("report" in res) || !res.report) return;
      if (dryRun) setPreview(res.report);
      else { setDone(res.report); setPreview(null); }
    });
  }

  if (done)
    return (
      <div className="space-y-4">
        <p className="rounded-lg bg-emerald-50 px-4 py-3 font-medium text-emerald-800">Importação concluída.</p>
        <Summary r={done} />
        <div className="flex gap-2">
          <Link href="/companies" className={buttonClass()}>Ver empresas</Link>
          <button type="button" className={buttonClass("secondary")} onClick={() => { setDone(null); setTable([]); setFileName(null); }}>Importar outro arquivo</button>
        </div>
      </div>
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <label className={cn(buttonClass("secondary"), "cursor-pointer")}>
          <FileUp size={15} /> {fileName ? "Trocar arquivo" : "Escolher arquivo CSV"}
          <input type="file" accept=".csv,text/csv,.txt" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        {fileName && <span className="text-sm text-slate-600">{fileName} · {body.length} linha(s)</span>}
        <a className="ml-auto text-sm font-medium text-brand-600 hover:underline" href={`data:text/csv;charset=utf-8,${encodeURIComponent("﻿" + TEMPLATE)}`} download="modelo-importacao-proleads.csv">Baixar planilha modelo</a>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {headers.length > 0 && (
        <>
          <div>
            <h3 className="font-semibold text-slate-900">1. Confira o que é cada coluna</h3>
            <p className="text-sm text-slate-500">Reconhecemos as colunas automaticamente. Ajuste se precisar; colunas “Ignorar” não são enviadas.</p>
            <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50">
                  <tr>{headers.map((h, i) => (
                    <th key={i} className="min-w-44 px-3 py-2 text-left align-top font-medium text-slate-700">
                      <span className="block truncate" title={h}>{h || `Coluna ${i + 1}`}</span>
                      <select aria-label={`Campo da coluna ${h}`} value={mapping[i] ?? ""} onChange={(e) => { const m = [...mapping]; m[i] = e.target.value; setMapping(m); setPreview(null); }} className={cn("input mt-1 py-1 text-xs", mapping[i] ? "border-brand-500" : "text-slate-400")}>
                        <option value="">Ignorar</option>
                        {Object.entries(fields).map(([k, v]) => <option key={k} value={k} disabled={mapping.includes(k) && mapping[i] !== k}>{v}</option>)}
                      </select>
                    </th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {body.slice(0, 5).map((r, i) => <tr key={i}>{headers.map((_, j) => <td key={j} className={cn("max-w-56 truncate px-3 py-2", !mapping[j] && "text-slate-300")}>{r[j]}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
            {body.length > 5 && <p className="mt-1 text-xs text-slate-400">Mostrando 5 de {body.length} linhas.</p>}
          </div>

          <div>
            <h3 className="font-semibold text-slate-900">2. Opções</h3>
            <label className="mt-2 flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={createContracts} onChange={(e) => { setCreateContracts(e.target.checked); setPreview(null); }} className="mt-0.5" />
              Criar contrato recorrente para clientes ativos com mensalidade (alimenta o MRR e as cobranças mensais)
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            {!hasName && <p className="text-sm text-amber-700">Indique qual coluna é a “Empresa / Razão social”.</p>}
            <button type="button" disabled={!hasName || pending} onClick={() => run(true)} className={buttonClass("secondary")}>{pending && !preview ? "Analisando…" : "3. Simular importação"}</button>
            {preview && <button type="button" disabled={pending || preview.created + preview.updated === 0} onClick={() => run(false)} className={buttonClass("success")}>{pending ? "Importando…" : `Confirmar importação`}</button>}
          </div>
          {preview && <Summary r={preview} simulated />}
        </>
      )}
    </div>
  );
}

function Summary({ r, simulated }: { r: Report; simulated?: boolean }) {
  const items = [
    ["Empresas novas", r.created],
    ["Atualizadas (campos vazios)", r.updated],
    ["Sem alteração", r.skipped],
    ["Contatos", r.contacts],
    ["Contratos recorrentes", r.contractsCreated],
  ] as const;
  return (
    <div className="space-y-3">
      {simulated && <p className="text-sm text-slate-500">Simulação — nada foi gravado ainda.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {items.map(([l, v]) => <div key={l} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{l}</p><p className="text-xl font-semibold text-slate-900">{v}</p></div>)}
      </div>
      {r.errors.length > 0 && (
        <details className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm" open={r.errors.length <= 10}>
          <summary className="cursor-pointer font-medium text-amber-900">{r.errors.length} aviso(s) — linhas com problema são ignoradas</summary>
          <ul className="mt-2 max-h-60 space-y-0.5 overflow-y-auto text-amber-800">{r.errors.slice(0, 200).map((e, i) => <li key={i}>Linha {e.line}: {e.message}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
