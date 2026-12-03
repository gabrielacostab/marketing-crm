import { describe, expect, it } from "vitest";
import { guessMapping, parseCsv } from "@/lib/csv-parse";
import { parseMoney } from "@/lib/format";
import { mapStatus, parseDateBR } from "@/server/import";

describe("leitura de CSV", () => {
  it("detecta ponto e vírgula, aspas e BOM", () => {
    const rows = parseCsv('﻿Empresa;Obs\n"Loja ""A"" Ltda";"linha1\nlinha2"\n\n;\nB;x\n');
    expect(rows).toEqual([["Empresa", "Obs"], ['Loja "A" Ltda', "linha1\nlinha2"], ["B", "x"]]);
  });
  it("detecta vírgula", () => {
    expect(parseCsv("a,b\r\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("mapeia cabeçalhos comuns", () => {
    expect(guessMapping(["Razão Social", "CNPJ", "UF", "Mensalidade", "E-mail do contato", "Coluna X"])).toEqual(["name", "document", "state", "monthlyValue", "contactEmail", ""]);
  });
});

describe("normalização de dados importados", () => {
  it("status", () => {
    expect(mapStatus("Ativo")).toBe("active");
    expect(mapStatus("CANCELADO")).toBe("churned");
    expect(mapStatus("Em negociação")).toBe("prospect");
    expect(mapStatus("pausado")).toBe("paused");
    expect(mapStatus("xyz")).toBeNull();
  });
  it("datas", () => {
    expect(parseDateBR("15/03/2025")).toBe("2025-03-15");
    expect(parseDateBR("2025-03-15")).toBe("2025-03-15");
    expect(parseDateBR("31/02/2025")).toBeNull();
    expect(parseDateBR("ontem")).toBeNull();
  });
  it("valores em reais", () => {
    expect(parseMoney("3.500,00")).toBe(350000);
    expect(parseMoney("R$ 1.234,56")).toBe(123456);
    expect(parseMoney("1500")).toBe(150000);
    expect(parseMoney("")).toBe(0);
    expect(parseMoney("1.200")).toBe(120000);
    expect(parseMoney("12.500.000")).toBe(1250000000);
    expect(parseMoney("1200.50")).toBe(120050);
    expect(parseMoney("0,5")).toBe(50);
  });
});
