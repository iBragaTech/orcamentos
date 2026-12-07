import { useSession } from "@/lib/auth/session";
import { BudgetTemplatePicker } from "./budget-template-picker";
import { RequiredMark } from "./item-quantity";
import { localAuthEnabled } from "@/lib/data/local-api";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TasyInsuranceSelect } from "@/components/portal/tasy-insurance-select";
import { useCreateRequest, useDoctors } from "@/lib/data/hooks";
import { TasyOpmeSelect, type TasyOpmeItem } from "@/components/portal/tasy-opme-select";
import type { TasyMaterialItem } from "@/components/portal/tasy-material-select";
import {
  TasyProcedureSelect,
  type TasyProcedureItem,
} from "@/components/portal/tasy-procedure-select";
import { TasyPatientSearch } from "@/components/portal/tasy-patient-search";
import {
  MultidisciplinarSelect,
  type EquipeItem,
} from "@/components/portal/multidisciplinar-select";
import { TagInput } from "@/components/portal/tag-input";
import { isValidCpf, telefonePessoaTasy } from "@/lib/data/tasy";
import { getTasyClient } from "@/lib/data/tasy-supabase";
import { getTasyExportStatus } from "@/lib/data/tasy-export";
import { createRequestKey } from "@/lib/request-key";
import { useDoctorBlockTime } from "@/lib/data/use-doctor-block-time";

const empty = {
  nome: "",
  nascimento: "",
  cpf: "",
  telefone: "",
  email: "",
  convenio: "",
  categoriaConvenio: "",
  // Campos do Comercial
  acomodacao: "",
  diariaEnf: "",
  diariaCti: "",
  anatomo: "",
  // Campos do Médico
  honorario: "",
  obsMedico: "",
};

function toNumber(value: string): number | null {
  const parsed = Number(value.replace(/\./g, "").replace(",", "."));
  return value.trim() === "" || Number.isNaN(parsed) ? null : parsed;
}

export function NewRequestDialog({
  trigger,
  origem: origemProp = "comercial",
}: {
  trigger: ReactNode;
  origem?: "comercial" | "medico";
}) {
  const [open, setOpen] = useState(false);
  const [requestKey, setRequestKey] = useState(createRequestKey);
  const [patientRevision, setPatientRevision] = useState(0);
  const [patientCode, setPatientCode] = useState("");
  const [originalPhone, setOriginalPhone] = useState("");
  const [patientNotFound, setPatientNotFound] = useState(false);
  const [form, setForm] = useState(empty);
  const [opme, setOpme] = useState<TasyOpmeItem[]>([]);
  const [materiais, setMateriais] = useState<TasyMaterialItem[]>([]);
  const [procedimento, setProcedimento] = useState<TasyProcedureItem[]>([]);
  const [somenteOpme, setSomenteOpme] = useState(false);
  const [adicionais, setAdicionais] = useState<TasyProcedureItem[]>([]);
  const [catalogContext, setCatalogContext] = useState({ cdConvenio: "", cdCategoria: "" });
  const [ctiOpcao, setCtiOpcao] = useState<"possui" | "reserva" | "nao">("nao");
  const [sangue, setSangue] = useState<string[]>([]);
  const [multidisciplinar, setMultidisciplinar] = useState<EquipeItem[]>([]);
  const [medicoUserId, setMedicoUserId] = useState("");
  const create = useCreateRequest();
  const { user } = useSession();
  // A secretária preenche o formulário do médico em nome de um dos médicos atribuídos a ela.
  const isSecretaria = user?.perfil === "Secretária";
  const origem = user?.perfil === "Médico" || isSecretaria ? "medico" : origemProp;
  const isMedico = origem === "medico";
  const escolheMedico = !isMedico || isSecretaria;
  const { data: medicos = [], isLoading: medicosLoading } = useDoctors();
  const diariaCtiAtiva = ctiOpcao !== "nao";
  const patientFieldsEditable = patientNotFound;
  const semProcedimentoPrincipal = somenteOpme;
  const blockTime = useDoctorBlockTime({
    open,
    medical: isMedico,
    procedureCode: somenteOpme ? undefined : procedimento[0]?.codigo,
  });

  const set = (key: keyof typeof empty) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function handleSubmit() {
    if (blockTime.loading) {
      toast.info("Aguarde a consulta do tempo médio do médico.");
      return;
    }
    if (escolheMedico && !medicoUserId) {
      toast.error("Selecione o médico solicitante.");
      return;
    }
    if (!form.nome.trim() || !form.cpf.trim()) {
      toast.error("Informe ao menos nome e CPF do paciente.");
      return;
    }
    if (!isValidCpf(form.cpf)) {
      toast.error("Informe um CPF válido com 11 dígitos.");
      return;
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      toast.error("Informe um e-mail válido.");
      return;
    }
    const blocoMinutos = toNumber(blockTime.value);
    if (
      !semProcedimentoPrincipal &&
      (blocoMinutos === null || blocoMinutos < 1 || !Number.isInteger(blocoMinutos))
    ) {
      toast.error("Informe o tempo de bloco em minutos (número inteiro maior que zero).");
      return;
    }

    if (
      [
        !isMedico && form.acomodacao ? form.diariaEnf : "",
        diariaCtiAtiva ? form.diariaCti : "",
      ].some((value) => value !== "" && (!Number.isInteger(Number(value)) || Number(value) < 1))
    ) {
      toast.error("Informe a quantidade de diárias como número inteiro maior que zero.");
      return;
    }

    if (!somenteOpme && !procedimento.length) {
      toast.error("Selecione o procedimento principal.");
      return;
    }
    if (somenteOpme && opme.length === 0) {
      toast.error("Selecione ao menos um item de OPME para solicitações somente de OPME.");
      return;
    }
    if (
      localAuthEnabled &&
      (!catalogContext.cdConvenio ||
        !catalogContext.cdCategoria ||
        (!somenteOpme && !procedimento.length) ||
        (!patientCode && !patientNotFound))
    ) {
      toast.error(
        !patientCode && !patientNotFound
          ? "Busque e selecione o paciente no Tasy."
          : !catalogContext.cdConvenio
            ? "Selecione o convênio."
            : !catalogContext.cdCategoria
              ? "Selecione a categoria do convênio."
              : "Selecione o procedimento principal.",
      );
      return;
    }
    if (patientNotFound && !form.nascimento) {
      toast.error("Informe a data de nascimento.");
      return;
    }
    if (
      [...procedimento, ...adicionais, ...materiais, ...opme].some(
        (item) =>
          !Number.isInteger(item.quantidade ?? 1) ||
          (item.quantidade ?? 1) < 1 ||
          (item.quantidade ?? 1) > 10000,
      )
    ) {
      toast.error("Informe quantidades inteiras entre 1 e 10.000.");
      return;
    }
    if (multidisciplinar.some((item) => !item.quantidade || Number(item.quantidade) < 1)) {
      toast.error("Informe a quantidade de sessões de cada serviço da equipe multidisciplinar.");
      return;
    }
    const opmeTexto = opme.map((item) => `${item.codigo} - ${item.nome}`).join("; ");
    const materiaisTexto = materiais.map((item) => `${item.codigo} - ${item.nome}`).join("; ");
    const convenioTexto = form.convenio.trim() ? `Convênio: ${form.convenio.trim()}` : "";
    const categoriaTexto = form.categoriaConvenio
      ? `Categoria do convênio: ${form.categoriaConvenio}`
      : "";
    const formatProcedure = (p: TasyProcedureItem) =>
      `${p.codigo} (origem ${p.origem}) - ${p.nome}`;
    const principalTexto = procedimento[0] ? formatProcedure(procedimento[0]) : "";
    const adicionaisTexto = adicionais.map(formatProcedure).join("; ");

    const observacoes = isMedico
      ? [
          form.email.trim() && `E-mail: ${form.email.trim()}`,
          convenioTexto,
          categoriaTexto,
          somenteOpme && "Somente OPME: Sim",
          principalTexto && `Procedimento principal: ${principalTexto}`,
          adicionaisTexto && `Procedimentos adicionais: ${adicionaisTexto}`,
          `CTI: ${ctiOpcao === "possui" ? "Possui CTI" : ctiOpcao === "reserva" ? "Reserva" : "Não"}`,
          diariaCtiAtiva && form.diariaCti && `Diária CTI: ${form.diariaCti}`,
        ]
          .filter(Boolean)
          .join("\n")
      : [
          form.email.trim() && `E-mail: ${form.email.trim()}`,
          convenioTexto,
          categoriaTexto,
          somenteOpme && "Somente OPME: Sim",
          principalTexto && `Procedimento principal: ${principalTexto}`,
          adicionaisTexto && `Procedimentos adicionais: ${adicionaisTexto}`,
          form.acomodacao &&
            `Acomodação: ${form.acomodacao === "enfermaria" ? "Enfermaria" : "Apartamento"}`,
          form.acomodacao && form.diariaEnf && `Diária Enf/Ap: ${form.diariaEnf}`,
          `CTI: ${ctiOpcao === "possui" ? "Possui CTI" : ctiOpcao === "reserva" ? "Reserva" : "Não"}`,
          diariaCtiAtiva && form.diariaCti && `Diária CTI: ${form.diariaCti}`,
          opmeTexto && `OPME: ${opmeTexto}`,
          materiaisTexto && `Materiais: ${materiaisTexto}`,
          form.anatomo && `Anátomo Patológico: ${form.anatomo}`,
          sangue.length && `Reserva de sangue: ${sangue.join("; ")}`,
          multidisciplinar.length &&
            `Equipe multidisciplinar/Fisioterapia: ${multidisciplinar
              .map((item) => (item.quantidade ? `${item.nome} ${item.quantidade}` : item.nome))
              .join("; ")}`,
          !somenteOpme && blockTime.value && `Tempo de bloco: ${blockTime.value}`,
        ]
          .filter(Boolean)
          .join("\n");

    try {
      let tasyPatientCode = patientCode;
      if (patientNotFound && !tasyPatientCode) {
        const createdPatient = await getTasyClient().salvarPessoaFisica({
          nmPessoaFisica: form.nome.trim(),
          dtNascimento: form.nascimento,
          nrCpf: form.cpf.trim().replace(/\D/g, ""),
        });
        tasyPatientCode = createdPatient.cdPessoaFisica;
        setPatientCode(tasyPatientCode);
        toast.success(`Pessoa cadastrada no Tasy com código ${tasyPatientCode}.`);
      }
      const createdId = await create.mutateAsync({
        ...(localAuthEnabled
          ? { requestKey, ...(form.email.trim() ? { email: form.email.trim() } : {}) }
          : {}),
        somenteOpme,
        opmeItems: opme.map(({ codigo, nome }) => ({ codigo, nome })),
        nome: form.nome.trim(),
        nascimento: form.nascimento,
        cpf: form.cpf.trim(),
        telefone: form.telefone.trim(),
        ...(localAuthEnabled && form.telefone.trim() !== originalPhone
          ? { telefoneAnterior: originalPhone }
          : {}),
        especialidade: principalTexto,
        observacoes,
        origem,
        ...(escolheMedico ? { medicoUserId } : {}),
        ...(tasyPatientCode &&
        catalogContext.cdConvenio &&
        catalogContext.cdCategoria &&
        (somenteOpme || procedimento.length)
          ? {
              tasy: {
                somenteOpme,
                cdPessoaFisica: tasyPatientCode,
                ...catalogContext,
                convenioNome: form.convenio,
                categoriaNome: form.categoriaConvenio,
                procedimentos: somenteOpme
                  ? []
                  : [...procedimento, ...adicionais].map(
                      ({ codigo, origem, quantidade = 1 }) => ({
                        codigo,
                        origem,
                        quantidade,
                      }),
                    ),
                materiais: [...materiais, ...opme].map(({ codigo, quantidade = 1 }) => ({
                  codigo,
                  quantidade,
                })),
              },
            }
          : {}),
        ...(isMedico
          ? {
              medico: {
                honorariosMedicos: 0,
                diaria: null,
                cti: null,
                opme: opmeTexto,
                anatomoPatologico: form.anatomo,
                reservaSangue: sangue.join("; "),
                equipeMultidisciplinar: multidisciplinar
                  .map((item) => (item.quantidade ? `${item.nome} ${item.quantidade}` : item.nome))
                  .join("; "),
                fisioterapia: null,
                tempoBloco: somenteOpme ? null : blockTime.value,
                obsMedico: form.obsMedico,
              },
            }
          : {}),
      });
      if (localAuthEnabled) {
        const exportStatus = await getTasyExportStatus(createdId).catch(() => null);
        if (exportStatus?.state === "confirmed")
          toast.success(`Solicitação criada no Tasy: ${exportStatus.tasy_id}. Aguardando cotação.`);
        else
          toast.warning(
            "Solicitação salva no portal. O envio ao Tasy está pendente; acompanhe nos detalhes da solicitação.",
          );
      } else
        toast.success(
          isMedico
            ? "Orçamento criado e enviado ao Comercial."
            : "Orçamento criado e enviado ao médico.",
        );
      setRequestKey(createRequestKey());
      setForm(empty);
      blockTime.reset();
      setPatientCode("");
      setPatientNotFound(false);
      setCtiOpcao("nao");
      setOpme([]);
      setMateriais([]);
      setProcedimento([]);
      setSomenteOpme(false);
      setAdicionais([]);
      setSangue([]);
      setMultidisciplinar([]);
      setMedicoUserId("");
      setCatalogContext({ cdConvenio: "", cdCategoria: "" });

      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível criar o orçamento.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          blockTime.reset();
          setPatientCode("");
          setPatientNotFound(false);
          setCatalogContext({ cdConvenio: "", cdCategoria: "" });
          setProcedimento([]);
          setSomenteOpme(false);
          setAdicionais([]);
          setMateriais([]);
          setOpme([]);
          setForm((f) => ({ ...f, convenio: "", categoriaConvenio: "" }));
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-6xl"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Novo orçamento</DialogTitle>
          <DialogDescription className={localAuthEnabled ? "sr-only" : undefined}>
            {localAuthEnabled
              ? "Cadastro de novo orçamento."
              : isMedico
                ? "Preencha os dados médicos. O orçamento segue para o Comercial completar os valores hospitalares."
                : "Os dados são salvos no banco e o orçamento segue para preenchimento do médico."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-6">
          {escolheMedico && (
            <section className="grid gap-4">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Médico solicitante
              </h3>
              <div className="grid gap-2 sm:max-w-md">
                <Label htmlFor="medico-solicitante">
                  Médico solicitante
                  <RequiredMark />
                </Label>
                <Select value={medicoUserId} onValueChange={setMedicoUserId}>
                  <SelectTrigger id="medico-solicitante" aria-label="Médico solicitante">
                    <SelectValue
                      placeholder={
                        medicosLoading
                          ? "Carregando médicos..."
                          : medicos.length
                            ? "Selecione o médico"
                            : isSecretaria
                              ? "Nenhum médico atribuído a você"
                              : "Nenhum médico cadastrado"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {medicos.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </section>
          )}
          <section className="grid gap-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Dados do paciente
            </h3>
            {open && (
              <TasyPatientSearch
                onNotFound={(cpf) => {
                  setOriginalPhone("");
                  setPatientCode("");
                  setPatientNotFound(true);
                  setForm((f) => ({
                    ...f,
                    nome: "",
                    nascimento: "",
                    cpf,
                    telefone: "",
                    email: "",
                  }));
                }}
                onSelect={(person) => {
                  setOriginalPhone(telefonePessoaTasy(person));
                  setPatientRevision((r) => r + 1);
                  setPatientCode(person.cdPessoaFisica);
                  setPatientNotFound(false);
                  setCatalogContext({ cdConvenio: "", cdCategoria: "" });
                  setProcedimento([]);
                  setAdicionais([]);
                  setForm((f) => ({
                    ...f,
                    nome: person.nmPessoaFisica ?? "",
                    nascimento: person.dtNascimento ?? "",
                    cpf: person.nrCpf ?? "",
                    telefone: telefonePessoaTasy(person),
                    email: person.dsEmail?.trim() ?? "",
                    convenio: "",
                    categoriaConvenio: "",
                  }));
                }}
              />
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="nome">
                  Nome completo
                  <RequiredMark />
                </Label>
                <Input
                  id="nome"
                  placeholder="Nome completo do paciente"
                  className="disabled:bg-muted-foreground/15 disabled:text-foreground disabled:opacity-100"
                  value={form.nome}
                  disabled={!patientFieldsEditable}
                  onChange={(e) => set("nome")(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="nascimento">
                  Data de nascimento
                  <RequiredMark />
                </Label>
                <Input
                  id="nascimento"
                  type="date"
                  className="disabled:bg-muted-foreground/15 disabled:text-foreground disabled:opacity-100"
                  value={form.nascimento}
                  disabled={!patientFieldsEditable}
                  onChange={(e) => set("nascimento")(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="cpf">
                  CPF
                  <RequiredMark />
                </Label>
                <Input
                  id="cpf"
                  placeholder="000.000.000-00"
                  className="disabled:bg-muted-foreground/15 disabled:text-foreground disabled:opacity-100"
                  value={form.cpf}
                  disabled={!patientFieldsEditable}
                  onChange={(e) => {
                    setPatientCode("");
                    setPatientNotFound(false);
                    set("cpf")(e.target.value);
                  }}
                />
              </div>
              <div className="grid grid-rows-[20px_auto_auto] gap-2">
                <Label htmlFor="telefone">Telefone</Label>
                <Input
                  id="telefone"
                  type="tel"
                  maxLength={40}
                  placeholder="(00) 00000-0000"
                  value={form.telefone}
                  disabled={!(patientFieldsEditable || (localAuthEnabled && patientCode))}
                  onChange={(e) => set("telefone")(e.target.value)}
                />
                {localAuthEnabled && patientCode && (
                  <p className="text-xs text-muted-foreground">
                    A alteração será salva no Tasy ao enviar a solicitação. Informe o DDD e o
                    número.
                  </p>
                )}
              </div>
              <div className="grid grid-rows-[20px_auto_auto] gap-2">
                <Label htmlFor="email">E-mail</Label>
                <Input
                  id="email"
                  type="email"
                  maxLength={255}
                  placeholder="paciente@email.com"
                  value={form.email}
                  onChange={(e) => set("email")(e.target.value)}
                />
              </div>
              {open && (
                <TasyInsuranceSelect
                  key={patientRevision}
                  onChange={(convenio, categoriaConvenio, cdConvenio, cdCategoria) => {
                    setForm((f) => ({ ...f, convenio, categoriaConvenio }));
                    setCatalogContext({ cdConvenio, cdCategoria });
                    setProcedimento([]);
                    setAdicionais([]);
                  }}
                />
              )}
              {open && localAuthEnabled && user?.perfil === "Médico" && (
                <BudgetTemplatePicker
                  key={user.id}
                  userId={user.id}
                  value={{ ...catalogContext, procedimento, adicionais, materiais, opme }}
                  onLoad={(model) => {
                    setProcedimento(somenteOpme ? [] : model.procedimento);
                    setAdicionais(somenteOpme ? [] : model.adicionais);
                    setOpme(model.opme);
                    blockTime.reset();
                  }}
                />
              )}
              <div className="grid gap-2 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>
                    Procedimento principal
                    {!somenteOpme && <RequiredMark />}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="somente-opme"
                      checked={somenteOpme}
                      onCheckedChange={(checked) => {
                        const onlyOpme = checked === true;
                        setSomenteOpme(onlyOpme);
                        if (onlyOpme) {
                          setProcedimento([]);
                          setAdicionais([]);
                          blockTime.reset();
                        }
                      }}
                    />
                    <Label htmlFor="somente-opme" className="font-normal">
                      Somente OPME
                    </Label>
                  </div>
                </div>
                <TasyProcedureSelect
                  key={`principal:${catalogContext.cdConvenio}:${catalogContext.cdCategoria}`}
                  {...catalogContext}
                  value={procedimento}
                  onChange={setProcedimento}
                  disabled={somenteOpme}
                />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label>Procedimentos adicionais</Label>
                <TasyProcedureSelect
                  key={`adicionais:${catalogContext.cdConvenio}:${catalogContext.cdCategoria}`}
                  {...catalogContext}
                  value={adicionais}
                  onChange={setAdicionais}
                  multiple
                  disabled={somenteOpme}
                />
              </div>
            </div>
          </section>

          <section className="grid gap-4">
            {!isMedico && (
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Dados do procedimento
              </h3>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {!isMedico && (
                <>
                  <div className="grid gap-2">
                    <Label>Tipo de acomodação</Label>
                    <div className="flex items-center gap-6 pt-1">
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={form.acomodacao === "enfermaria"}
                          onCheckedChange={(c) => set("acomodacao")(c ? "enfermaria" : "")}
                        />
                        Enfermaria
                      </label>
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={form.acomodacao === "apartamento"}
                          onCheckedChange={(c) => set("acomodacao")(c ? "apartamento" : "")}
                        />
                        Apartamento
                      </label>
                    </div>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="diaria-enf">Diária Enf / Ap</Label>
                    <Input
                      id="diaria-enf"
                      disabled={!form.acomodacao}
                      type="number"
                      min={1}
                      step={1}
                      placeholder="Quantidade de diárias"
                      value={form.diariaEnf}
                      onChange={(e) => set("diariaEnf")(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="grid gap-4">
              <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                CTI
              </h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <RadioGroup
                  aria-label="CTI"
                  className="flex flex-wrap items-center gap-6"
                  value={ctiOpcao}
                  onValueChange={(value: "possui" | "reserva" | "nao") => {
                    setCtiOpcao(value);
                    if (value === "nao") set("diariaCti")("");
                  }}
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem id="cti-possui" value="possui" />
                    <Label htmlFor="cti-possui" className="font-normal">
                      Possui CTI
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem id="cti-reserva" value="reserva" />
                    <Label htmlFor="cti-reserva" className="font-normal">
                      Reserva
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem id="cti-nao" value="nao" />
                    <Label htmlFor="cti-nao" className="font-normal">
                      Não
                    </Label>
                  </div>
                </RadioGroup>
                {diariaCtiAtiva && (
                  <div className="grid gap-2">
                    <Label htmlFor="diaria-cti">Diária CTI</Label>
                    <Input
                      id="diaria-cti"
                      type="number"
                      min={1}
                      step={1}
                      placeholder="Quantidade de diárias"
                      value={form.diariaCti}
                      onChange={(e) => set("diariaCti")(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2 sm:col-span-2">
                <Label>
                  OPME{isMedico ? " (item, quantidade e fornecedor)" : ""}
                  {somenteOpme && <RequiredMark />}
                </Label>
                <TasyOpmeSelect {...catalogContext} value={opme} onChange={setOpme} />
              </div>

              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="anamoto">Anátomo Patológico</Label>
                <Textarea
                  id="anamoto"
                  rows={2}
                  placeholder="Descrição"
                  value={form.anatomo}
                  onChange={(e) => set("anatomo")(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="sangue">
                  {isMedico ? "Reserva de sangue (material e quantidade)" : "Reserva de sangue"}
                </Label>
                <TagInput
                  id="sangue"
                  placeholder="Ex.: 2 concentrados de hemácias"
                  hint="Pressione Enter para adicionar mais itens"
                  value={sangue}
                  onChange={setSangue}
                />
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor="multidisciplinar">
                  {isMedico ? "Equipe multidisciplinar" : "Equipe multidisciplinar/Fisioterapia"}
                </Label>
                <MultidisciplinarSelect
                  id="multidisciplinar"
                  value={multidisciplinar}
                  onChange={setMultidisciplinar}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="bloco">
                  Tempo de bloco (minutos)
                  {!semProcedimentoPrincipal && <RequiredMark />}
                </Label>
                <Input
                  id="bloco"
                  inputMode="numeric"
                  placeholder="Insira o tempo em minutos"
                  value={blockTime.value}
                  readOnly={blockTime.readOnly}
                  aria-busy={blockTime.loading}
                  aria-describedby="bloco-hint"
                  onChange={(e) => blockTime.setValue(e.target.value)}
                />
                <p id="bloco-hint" className="text-xs text-muted-foreground" aria-live="polite">
                  {blockTime.hint}
                </p>
                {blockTime.warning && (
                  <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">
                    {blockTime.warning}
                  </p>
                )}
              </div>

              {isMedico ? (
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="obs-medico">Observações do médico</Label>
                  <Textarea
                    id="obs-medico"
                    rows={2}
                    placeholder="Informações adicionais para Custos"
                    value={form.obsMedico}
                    onChange={(e) => set("obsMedico")(e.target.value)}
                  />
                </div>
              ) : null}
            </div>
          </section>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="outline" className="w-full sm:w-auto" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button className="w-full sm:w-auto" onClick={handleSubmit} disabled={create.isPending}>
            {create.isPending
              ? "Salvando..."
              : isMedico && !localAuthEnabled
                ? "Criar e enviar ao Comercial"
                : "Criar orçamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
