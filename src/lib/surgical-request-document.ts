import logoHorizontal from "@/assets/logo-horizontal.png";
import {
  surgicalAppointmentStatusLabels,
  type SurgicalAppointmentStatus,
  type SurgicalMaterialItem,
  type SurgicalRequestDetails,
} from "@/data/surgical-appointments";
import type { ProcedureSelectionItem } from "@/data/procedure-catalog";

export interface SurgicalRequestDocumentInput {
  patientName: string;
  patientCpf: string;
  doctorName: string;
  desiredDate: string;
  status?: SurgicalAppointmentStatus;
  createdAt?: string;
  dados: SurgicalRequestDetails | null;
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function text(value: unknown): string {
  const clean = String(value ?? "").trim();
  return clean ? esc(clean).replace(/\r?\n/g, "<br />") : "—";
}

function yesNo(value: string | undefined): string {
  return value === "sim" ? "Sim" : value === "nao" ? "Não" : "—";
}

function cpfBr(value: string): string {
  return value.replace(/\D/g, "").replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
}

function dateBr(value: string): string {
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : "—";
}

function cell(label: string, value: string, span = 1): string {
  return `<div class="cell" style="grid-column: span ${span}"><span class="lbl">${esc(label)}</span><span class="val">${value}</span></div>`;
}

function procedureRows(items: ProcedureSelectionItem[], tipo: string): string {
  return items
    .map(
      (item) =>
        `<tr><td>${esc(tipo)}</td><td class="c">${esc(item.cdProcedimento || item.codigo || "—")}</td><td>${esc(item.nome)}</td><td class="c">${esc(item.quantidade)}</td></tr>`,
    )
    .join("");
}

function materialTable(title: string, items: SurgicalMaterialItem[]): string {
  if (!items.length) return "";
  const rows = items
    .map(
      (item) =>
        `<tr><td class="c">${esc(item.codigo || "—")}</td><td>${esc(item.material)}</td><td class="c">${esc(item.quantidade ?? 1)}</td></tr>`,
    )
    .join("");
  return `<h2>${esc(title)}</h2>
<table class="items"><thead><tr><th class="c" style="width:16%">Código</th><th>Material</th><th class="c" style="width:12%">Qtde</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function buildSurgicalRequestHtml(
  input: SurgicalRequestDocumentInput,
  institutionName?: string,
): string {
  const d = input.dados;
  const hospital = institutionName?.trim() || "Hospital Evangélico de Belo Horizonte";
  const logo = new URL(logoHorizontal, window.location.origin).href;
  const now = new Date();
  const emitted = `${now.toLocaleDateString("pt-BR")} ${now.toLocaleTimeString("pt-BR", { hour12: false })}`;
  const hora = d?.dataCirurgia?.slice(11, 16) ?? "";
  const equipamentos = (d?.equipamentos ?? [])
    .map((item) =>
      item === "Outros" && d?.equipamentosOutros?.trim() ? `Outros: ${d.equipamentosOutros.trim()}` : item,
    )
    .join(", ");
  const origem =
    d?.origemPaciente === "Outros" && d.origemOutros?.trim()
      ? `Outros: ${d.origemOutros.trim()}`
      : d?.origemPaciente;
  const anatomia =
    d?.anatomiaPatologica && d.anatomiaQuantidade
      ? `${d.anatomiaPatologica} (quantidade: ${d.anatomiaQuantidade})`
      : d?.anatomiaPatologica;
  const procedimentos =
    procedureRows(d?.procedimentoPrincipal ?? [], "Principal") +
    procedureRows(d?.procedimentosAdicionais ?? [], "Adicional");

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Solicitação cirúrgica ${esc(d?.numeroSolicitacaoPortal ?? "")} — ${esc(input.patientName)}</title>
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 10.5px;
         margin: 0 auto; padding: 0; background: #fff; max-width: 210mm; }
  @media screen { html { background: #e9edf1; } body { margin: 16px auto; padding: 10mm; background:#fff; box-shadow: 0 2px 14px rgba(0,0,0,.15); } }
  .sheet { border: 1px solid #000; }
  header { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-bottom: 1px solid #000; }
  header img { height: 46px; }
  .title { flex: 1; text-align: center; }
  .title .h1 { font-size: 17px; text-transform: uppercase; line-height: 1.15; }
  .title .h2 { font-size: 13px; font-weight: bold; margin-top: 4px; }
  .doc-num { font-size: 13px; font-weight: bold; letter-spacing: .08em; text-align: right; min-width: 70px; }
  h2 { margin: 0; padding: 4px 8px; font-size: 10.5px; text-transform: uppercase; letter-spacing: .04em;
       background: #0d4a78; color: #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; break-after: avoid; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); }
  .cell { padding: 4px 8px; border-bottom: 1px solid #cfcfcf; border-right: 1px solid #cfcfcf; min-width: 0; break-inside: avoid; }
  .lbl { display: block; font-size: 8.5px; text-transform: uppercase; color: #444; }
  .val { display: block; font-size: 10.5px; margin-top: 1px; overflow-wrap: anywhere; }
  .items { width: 100%; border-collapse: collapse; }
  .items thead th { background: #d9d9d9; font-weight: normal; padding: 4px 6px; border-bottom: 1px solid #9a9a9a; text-align: left;
                    print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .items td { padding: 4px 6px; border-bottom: 1px solid #e4e4e4; overflow-wrap: anywhere; }
  .items tr { break-inside: avoid; }
  .items .c { text-align: center; }
  .sign { margin: 56px 12px 18px; display: flex; justify-content: flex-end; break-inside: avoid; }
  .sign div { width: 46%; border-top: 1px solid #000; text-align: center; padding-top: 4px; }
  footer { display: flex; justify-content: space-between; border-top: 1px solid #000; padding: 4px 12px; font-size: 10px; }
  @media print { .noprint { display: none !important; } body { margin: 0; padding: 0; box-shadow: none; } }
  .noprint { position: fixed; top: 10px; right: 10px; }
  .noprint button { background: #0d4a78; color: #fff; border: 0; border-radius: 6px;
                    padding: 10px 16px; font-size: 13px; cursor: pointer; }
</style>
</head>
<body>
<div class="noprint"><button onclick="window.print()">Salvar / Imprimir PDF</button></div>
<div class="sheet">
<header>
  <img src="${esc(logo)}" alt="${esc(hospital)}" />
  <div class="title">
    <div class="h1">${esc(hospital)}</div>
    <div class="h2">Solicitação de Procedimento Cirúrgico</div>
  </div>
  <div class="doc-num">${esc(d?.numeroSolicitacaoPortal ?? "")}</div>
</header>

<h2>Identificação</h2>
<div class="grid">
  ${cell("Paciente", text(input.patientName), 2)}
  ${cell("CPF", text(cpfBr(input.patientCpf)))}
  ${cell("Convênio", text(d?.convenio))}
  ${cell("Médico solicitante / Cirurgião", text(input.doctorName), 2)}
  ${cell("Solicitado em", input.createdAt ? esc(new Date(input.createdAt).toLocaleDateString("pt-BR")) : esc(now.toLocaleDateString("pt-BR")))}
  ${cell("Situação", input.status ? esc(surgicalAppointmentStatusLabels[input.status]) : "Solicitado")}
</div>

<h2>Dados clínicos</h2>
<div class="grid">
  ${cell("Diagnóstico", text(d?.diagnostico), 4)}
  ${cell("Alergias", text(d?.alergias), 2)}
  ${cell("CID", text(d?.cid), 2)}
  ${cell("Utilização de CTI no POI", yesNo(d?.ctiResposta))}
  ${cell("Motivo da vaga no CTI", text(d?.motivoCti), 3)}
</div>

<h2>Informações da cirurgia</h2>
<div class="grid">
  ${cell("Data prevista da cirurgia", esc(`${dateBr(input.desiredDate)} ${hora}`.trim()))}
  ${cell("Duração prevista", d?.duracaoPrevistaMin ? `${esc(d.duracaoPrevistaMin)} min` : "—")}
  ${cell("Lateralidade", text(d?.lateralidade))}
  ${cell("Porte", text(d?.porte))}
  ${cell("Regime de internação", text(d?.regimeInternacao))}
  ${cell("Tipo", text(d?.tipo))}
  ${cell("Origem do paciente", text(origem), 2)}
  ${cell("Anestesia", text(d?.anestesia))}
  ${cell("Nº de auxiliares", text(d?.numAuxiliares))}
  ${cell("Testemunha de Jeová", yesNo(d?.jeovaResposta))}
  ${cell("Transfusão de hemoderivados", yesNo(d?.transfusaoResposta))}
  ${cell("Anatomia patológica", text(anatomia), 2)}
  ${cell("Movimento do paciente", text(d?.movimentoPaciente), 2)}
</div>

<h2>Procedimentos</h2>
<table class="items"><thead><tr><th style="width:14%">Tipo</th><th class="c" style="width:16%">Código</th><th>Procedimento</th><th class="c" style="width:12%">Qtde</th></tr></thead>
<tbody>${procedimentos || '<tr><td colspan="4">—</td></tr>'}</tbody></table>

<h2>Equipamentos e materiais especiais</h2>
<div class="grid">${cell("Equipamentos", text(equipamentos), 4)}</div>

${materialTable("OPME", d?.opme ?? [])}
${materialTable("Reserva de fios cirúrgicos", d?.fiosCirurgicos ?? [])}

<h2>Observações</h2>
<div class="grid">${cell("Observações", text(d?.observacoes), 4)}</div>

<div class="sign"><div>${esc(input.doctorName || "Médico solicitante")}<br />Assinatura e carimbo</div></div>
<footer>
  <span>Emitido em ${esc(emitted)}</span>
  <span>${esc(hospital)}</span>
</footer>
</div>
</body>
</html>`;
}

/** Abre a solicitação em nova aba, pronta para imprimir ou salvar em PDF. */
export function openSurgicalRequestDocument(
  input: SurgicalRequestDocumentInput,
  institutionName?: string,
): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.write(buildSurgicalRequestHtml(input, institutionName));
  win.document.close();
  return true;
}
