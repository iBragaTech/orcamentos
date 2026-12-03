import type { ProcedureSelectionItem } from "./procedure-catalog";

export type SurgicalAppointmentStatus = "solicitado" | "confirmado" | "cancelado";

/** Item de material com quantidade (OPME e reserva de fios cirúrgicos). */
export interface SurgicalMaterialItem {
  material: string;
  quantidade: number | null;
  codigo?: string;
  grupo?: string | null;
}

/** Detalhes completos da solicitação de procedimento cirúrgico. */
export interface SurgicalRequestDetails {
  numeroSolicitacaoPortal?: string;
  nrSequenciaFilaTasy?: string | null;
  statusFilaTasy?: "pendente" | "registrada" | "falhou" | "verificar";
  observacoes: string;
  diagnostico: string;
  alergias: string;
  cid: string;
  ctiResposta: "" | "sim" | "nao";
  motivoCti: string;
  procedimentoPrincipal: ProcedureSelectionItem[];
  procedimentosAdicionais: ProcedureSelectionItem[];
  lateralidade: string;
  regimeInternacao: string;
  tipo: string;
  origemPaciente: string;
  origemOutros: string;
  convenio: string;
  cdConvenio?: string;
  dataCirurgia: string; // datetime-local
  duracaoPrevistaMin: number | null;
  porte: string;
  anestesia: string;
  numAuxiliares: number | null;
  jeovaResposta: "" | "sim" | "nao";
  transfusaoResposta: "" | "sim" | "nao";
  anatomiaPatologica: string;
  anatomiaQuantidade: number | null;
  equipamentos: string[];
  equipamentosOutros: string;
  movimentoPaciente: string;
  opme: SurgicalMaterialItem[];
  fiosCirurgicos: SurgicalMaterialItem[];
}

export interface SurgicalAppointment {
  id: string;
  patientName: string;
  patientCpf: string;
  doctorUserId: string;
  doctorName: string;
  desiredDate: string;
  status: SurgicalAppointmentStatus;
  createdAt: string;
  dados: SurgicalRequestDetails | null;
}

export interface NewSurgicalAppointmentInput {
  patientName: string;
  patientCpf: string;
  desiredDate: string;
  doctorUserId?: string;
  dados?: SurgicalRequestDetails | null;
}

export const surgicalAppointmentStatusLabels: Record<SurgicalAppointmentStatus, string> = {
  solicitado: "Solicitado",
  confirmado: "Confirmado",
  cancelado: "Cancelado",
};

export const emptySurgicalRequestDetails: SurgicalRequestDetails = {
  observacoes: "",
  diagnostico: "",
  alergias: "",
  cid: "",
  ctiResposta: "",
  motivoCti: "",
  procedimentoPrincipal: [],
  procedimentosAdicionais: [],
  lateralidade: "",
  regimeInternacao: "",
  tipo: "",
  origemPaciente: "",
  origemOutros: "",
  convenio: "",
  cdConvenio: "",
  dataCirurgia: "",
  duracaoPrevistaMin: null,
  porte: "",
  anestesia: "",
  numAuxiliares: null,
  jeovaResposta: "",
  transfusaoResposta: "",
  anatomiaPatologica: "",
  anatomiaQuantidade: null,
  equipamentos: [],
  equipamentosOutros: "",
  movimentoPaciente: "",
  opme: [],
  fiosCirurgicos: [],
};

function toProcedureList(value: unknown): ProcedureSelectionItem[] {
  // Solicitações antigas guardavam o procedimento como texto simples.
  const list = Array.isArray(value) ? value : value == null || value === "" ? [] : [value];
  return list.flatMap((item): ProcedureSelectionItem[] => {
    if (typeof item === "string") {
      const nome = item.trim();
      return nome ? [{ codigo: "", nome, quantidade: 1, origem: "digitado" }] : [];
    }
    if (!item || typeof item !== "object") return [];
    const raw = item as Partial<ProcedureSelectionItem>;
    const nome = String(raw.nome ?? "").trim();
    if (!nome) return [];
    const quantidade = Number(raw.quantidade);
    return [
      {
        ...raw,
        codigo: String(raw.codigo ?? ""),
        nome,
        quantidade: Number.isFinite(quantidade) && quantidade > 0 ? quantidade : 1,
        origem: raw.origem === "catalogo" ? "catalogo" : "digitado",
      },
    ];
  });
}

function toMaterialList(value: unknown): SurgicalMaterialItem[] {
  const list = Array.isArray(value) ? value : value == null || value === "" ? [] : [value];
  return list.flatMap((item): SurgicalMaterialItem[] => {
    if (typeof item === "string") {
      const material = item.trim();
      return material ? [{ material, quantidade: null }] : [];
    }
    if (!item || typeof item !== "object") return [];
    const raw = item as Partial<SurgicalMaterialItem>;
    const material = String(raw.material ?? "").trim();
    if (!material) return [];
    const quantidade = raw.quantidade == null ? null : Number(raw.quantidade);
    return [{ ...raw, material, quantidade: Number.isFinite(quantidade) ? quantidade : null }];
  });
}

function toStringList(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value == null || value === "" ? [] : [value];
  return list.map((item) => String(item ?? "").trim()).filter(Boolean);
}

/**
 * Garante que os campos de lista da solicitação sejam sempre listas,
 * mesmo em registros gravados por versões antigas do formulário.
 */
export function normalizeSurgicalDetails(value: unknown): SurgicalRequestDetails | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  return {
    ...emptySurgicalRequestDetails,
    ...(raw as Partial<SurgicalRequestDetails>),
    procedimentoPrincipal: toProcedureList(raw["procedimentoPrincipal"]),
    procedimentosAdicionais: toProcedureList(raw["procedimentosAdicionais"]),
    equipamentos: toStringList(raw["equipamentos"]),
    opme: toMaterialList(raw["opme"]),
    fiosCirurgicos: toMaterialList(raw["fiosCirurgicos"]),
  };
}
