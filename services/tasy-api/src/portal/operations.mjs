import { custosOperations, requireCustos, isCustos, visibleRequest } from "./custos.mjs";
import { budgetTemplateOperations } from "./budget-templates.mjs";
import {
  linkFields,
  principalForLink,
  storeLink,
  tasyUsernameForDirectoryLogin,
} from "./tasy-users.mjs";
import { z } from "zod";
import { ApiError } from "../errors.mjs";
import { createUser, parse, userSchema } from "./auth.mjs";
import { tasySelection } from "../orcamento-schema.mjs";
import { confirmZeroReference } from "./pricing.mjs";
import { requestScope } from "./request-scope.mjs";

const text = z.string().max(8000);
const money = z.number().finite().min(0).max(9999999999.99).nullable();
const date = z
  .string()
  .refine(
    (v) =>
      v === "" ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v) &&
        !isNaN(Date.parse(`${v}T00:00:00Z`)) &&
        new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v),
  );
const fees = z
  .object({
    honorariosMedicos: money,
    diaria: money,
    cti: money,
    fisioterapia: z.number().int().min(0).max(10000).nullable(),
    tempoBloco: text,
    opme: text,
    anatomoPatologico: text,
    reservaSangue: text,
    equipeMultidisciplinar: text,
    obsMedico: text,
  })
  .strict();
const validCpf = (value) => {
  return /^\d{11}$/.test(value) && !/^(\d)\1{10}$/.test(value);
};
const newRequest = z
  .object({
    requestKey: z.string().uuid().optional(),
    nome: z.string().trim().min(1).max(120),
    nascimento: date,
    cpf: z
      .string()
      .regex(/^[\d.\- ]+$/)
      .transform((v) => v.replace(/\D/g, ""))
      .refine(validCpf, "CPF inválido."),
    telefone: z.string().max(40),
    telefoneAnterior: z.string().max(40).optional(),
    email: z.string().trim().email().max(255).optional(),
    especialidade: text.optional(),
    tipoConsulta: text.optional(),
    dataDesejada: date.optional(),
    observacoes: text.optional(),
    somenteOpme: z.boolean().optional().default(false),
    opmeItems: z
      .array(
        z
          .object({
            codigo: z.string().trim().min(1).max(30),
            nome: z.string().trim().min(1).max(200),
          })
          .strict(),
      )
      .max(100)
      .optional()
      .default([]),
    origem: z.enum(["comercial", "medico"]).default("comercial"),
    medicoUserId: z.string().uuid().optional(),
    medico: fees.optional(),
    tasy: tasySelection.optional(),
  })
  .strict()
  .refine((v) => (v.origem === "medico") === Boolean(v.medico))
  .refine(
    (v) => v.origem !== "medico" || v.medico?.honorariosMedicos != null,
    "Informe o honorário solicitado.",
  )
  .refine((v) => !v.somenteOpme || v.opmeItems.length > 0, "Selecione ao menos um item de OPME.");
const settings = z
  .object({
    nome: text,
    cnpj: z.string().max(30),
    endereco: text,
    telefone: z.string().max(40),
    emailNotificacoes: z.union([z.literal(""), z.string().email()]),
  })
  .strict();
const uuid = z.string().uuid();
const idInput = z.object({ id: uuid }).strict();
const surgicalAppointmentInput = z
  .object({
    patientName: z.string().trim().min(1).max(120),
    patientCpf: z
      .string()
      .transform((value) => value.replace(/\D/g, ""))
      .refine(validCpf, "CPF inválido."),
    desiredDate: date.refine((value) => value !== "", "Informe a data desejada."),
    doctorUserId: uuid.optional(),
    dados: z.record(z.unknown()).optional(),
  })
  .strict();
const medicoIds = z.array(z.string().uuid()).max(500).optional();
// Mantém os vínculos secretária → médicos coerentes com o perfil do usuário.
// `ids` indefinido preserva os vínculos atuais de uma secretária.
async function setSecretaryDoctors(tx, userId, perfil, ids) {
  if (perfil !== "Médico")
    await tx.query("DELETE FROM portal.secretary_doctors WHERE doctor_id=$1", [userId]);
  if (perfil !== "Secretária") {
    await tx.query("DELETE FROM portal.secretary_doctors WHERE secretary_id=$1", [userId]);
    return;
  }
  if (ids === undefined) return;
  const unique = [...new Set(ids)];
  if (!unique.length)
    throw new ApiError(400, "INVALID_INPUT", "Selecione ao menos um médico para a secretária.");
  await tx.query("DELETE FROM portal.secretary_doctors WHERE secretary_id=$1", [userId]);
  for (const id of unique) {
    const added = await tx.query(
      `INSERT INTO portal.secretary_doctors(secretary_id,doctor_id)
      SELECT $1::uuid,id FROM portal.users WHERE id=$2::uuid AND perfil='Médico' RETURNING doctor_id`,
      [userId, id],
    );
    if (!added.rows.length) throw new ApiError(400, "INVALID_INPUT", "Médico atribuído inválido.");
  }
}
const allowed = (user, roles) => {
  if (!roles.includes(user.perfil))
    throw new ApiError(403, "FORBIDDEN", "Operação não autorizada para seu perfil.");
};
const fmtDate = (value) =>
  value ? new Date(value).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—";
const fmtTime = (value) =>
  value ? new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
const portalToday = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
};
const addCalendarMonths = (value, months) => {
  const [year, month, day] = value.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
};
const rowDto = (row, user) => ({
  ...visibleRequest(row, user),
  id: row.id,
  numero: row.numero,
  status: row.status,
  data: fmtDate(row.created_at),
});
async function getAccessible(db, id, user, lock = false, contactOnly = false) {
  const { rows } = await db.query(
    `SELECT * FROM portal.requests WHERE id = $1
    AND COALESCE(data->>'excluido','false') <> 'true'
    AND ${requestScope("$2", "$3")} ${lock ? "FOR UPDATE" : ""}`,
    [id, user.perfil, user.id],
  );
  if (!rows.length) throw new ApiError(404, "NOT_FOUND", "Orçamento não encontrado.");
  if (lock && !contactOnly && rows[0].data.tasyGerenciado)
    throw new ApiError(
      409,
      "TASY_MANAGED",
      "Os valores, itens e a aprovação deste orçamento são alterados no Tasy.",
    );
  if (lock && !contactOnly && rows[0].status === "concluido")
    throw new ApiError(409, "INVALID_STATE", "Orçamento aprovado não pode ser alterado.");
  if (lock && !contactOnly && rows[0].data.inativo)
    throw new ApiError(409, "INACTIVE_REQUEST", "Orçamento inativo não pode ser alterado.");
  if (
    lock &&
    !contactOnly &&
    (
      await db.query(
        "SELECT request_id FROM portal.tasy_exports WHERE request_id=$1 AND COALESCE(snapshot->>'mode','legacy') <> 'initial'",
        [id],
      )
    ).rows.length
  )
    throw new ApiError(
      409,
      "EXPORT_FROZEN",
      "Orçamento com envio Tasy iniciado. Edição bloqueada para preservar o conteúdo enviado.",
    );
  return rows[0];
}
const event = (db, id, user, title, description = "") =>
  db.query("INSERT INTO portal.events(request_id,actor_id,titulo,descricao) VALUES ($1,$2,$3,$4)", [
    id,
    user.id,
    title,
    description,
  ]);

export function createPortalOperations(
  db,
  {
    calculateQuote,
    auditIdentity = () => null,
    validateTasyLink,
    syncPatientPhone,
    syncPatientEmail,
    enqueueExport,
    enqueueNewEmail,
    tasyManaged = false,
    directoryEnabled = false,
    getTasyUserOptions,
    insertSurgicalWaitlist,
  } = {},
) {
  const handlers = {
    ...budgetTemplateOperations(db),
    ...custosOperations({ db, getAccessible, event, calculateQuote, auditIdentity }),
    listSurgicalAppointments: async (_input, user) => {
      const firstAccessReadOnly = user.auth_source === "ad" && user.portal_access_ready === false;
      if (!firstAccessReadOnly) allowed(user, ["Administrador", "Médico", "Gerais", "Secretária"]);
      const result = await db.query(
        `SELECT id,patient_name AS "patientName",patient_cpf AS "patientCpf",
        doctor_user_id AS "doctorUserId",doctor_name AS "doctorName",
        desired_date::text AS "desiredDate",status,created_at AS "createdAt",dados
        FROM portal.surgical_appointments
        WHERE ($1 = 'Administrador' OR doctor_user_id = $2
          OR ($1='Secretária' AND doctor_user_id IN
            (SELECT doctor_id FROM portal.secretary_doctors WHERE secretary_id=$2)))
        ORDER BY desired_date,created_at DESC`,
        [user.perfil, user.id],
      );
      return result.rows;
    },
    createSurgicalAppointment: async (input, user) => {
      allowed(user, ["Médico", "Gerais", "Secretária"]);
      const value = parse(surgicalAppointmentInput, input);
      let doctor = { id: user.id, nome: user.nome };
      if (user.perfil === "Secretária") {
        if (!value.doctorUserId)
          throw new ApiError(400, "INVALID_INPUT", "Selecione o médico solicitante.");
        const assigned = await db.query(
          `SELECT u.id,u.nome FROM portal.users u JOIN portal.secretary_doctors sd ON sd.doctor_id=u.id
          WHERE u.id=$1 AND sd.secretary_id=$2 AND u.perfil='Médico' AND u.ativo=true`,
          [value.doctorUserId, user.id],
        );
        if (!assigned.rows.length)
          throw new ApiError(403, "FORBIDDEN", "Este médico não está atribuído a você.");
        doctor = assigned.rows[0];
      }
      if (user.perfil === "Médico" && value.doctorUserId && value.doctorUserId !== user.id)
        throw new ApiError(
          403,
          "FORBIDDEN",
          "O médico cria solicitações apenas em seu próprio nome.",
        );
      const today = portalToday();
      if (value.desiredDate < today)
        throw new ApiError(400, "INVALID_DATE", "A data desejada não pode estar no passado.");
      if (value.desiredDate > addCalendarMonths(today, 3))
        throw new ApiError(400, "DATE_TOO_FAR", "O agendamento deve ocorrer em até 3 meses.");
      const cdConvenio = value.dados?.cdConvenio;
      const nrSeqProcInterno = value.dados?.procedimentoPrincipal?.[0]?.codigo;
      const dtPrevistaInternacao = value.dados?.dataCirurgia;
      const surgeryDate =
        typeof dtPrevistaInternacao === "string" ? dtPrevistaInternacao.slice(0, 10) : "";
      if (!/^\d{1,15}$/.test(String(cdConvenio ?? "")))
        throw new ApiError(400, "INVALID_CONVENIO", "Selecione um convênio válido do Tasy.");
      if (!/^\d{1,15}$/.test(String(nrSeqProcInterno ?? "")))
        throw new ApiError(400, "INVALID_PROCEDURE", "Selecione um procedimento interno do Tasy.");
      if (
        typeof dtPrevistaInternacao !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dtPrevistaInternacao) ||
        surgeryDate !== value.desiredDate
      )
        throw new ApiError(400, "INVALID_DATE", "Informe a data e hora prevista da cirurgia.");
      if (surgeryDate > addCalendarMonths(today, 3))
        throw new ApiError(400, "DATE_TOO_FAR", "O agendamento deve ocorrer em até 3 meses.");
      if (!insertSurgicalWaitlist)
        throw new ApiError(
          503,
          "TASY_DISABLED",
          "A gravação da fila de espera no Tasy não está habilitada.",
        );
      const numberResult = await db.query(
        "SELECT nextval('portal.surgical_request_numbers')::text AS value",
      );
      const portalNumber = `CIR-${today.slice(0, 4)}-${numberResult.rows[0].value.padStart(6, "0")}`;
      const dados = {
        ...(value.dados ?? {}),
        numeroSolicitacaoPortal: portalNumber,
        nrSequenciaFilaTasy: null,
        statusFilaTasy: "pendente",
      };
      const result = await db.query(
        `INSERT INTO portal.surgical_appointments
        (patient_name,patient_cpf,doctor_user_id,doctor_name,desired_date,dados)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING id`,
        [
          value.patientName,
          value.patientCpf,
          doctor.id,
          doctor.nome,
          value.desiredDate,
          JSON.stringify(dados),
        ],
      );
      const id = result.rows[0].id;
      let tasy;
      try {
        tasy = await insertSurgicalWaitlist(
          {
            nrCpf: value.patientCpf,
            cdConvenio: String(cdConvenio),
            nrSeqProcInterno: String(nrSeqProcInterno),
            dtPrevistaInternacao,
            numeroSolicitacaoPortal: portalNumber,
          },
          user,
        );
      } catch (error) {
        dados.statusFilaTasy = error?.code === "WRITE_OUTCOME_UNKNOWN" ? "verificar" : "falhou";
        await db.query(
          "UPDATE portal.surgical_appointments SET dados=$2::jsonb,updated_at=now() WHERE id=$1",
          [id, JSON.stringify(dados)],
        );
        throw error;
      }
      dados.nrSequenciaFilaTasy = tasy.nrSequencia;
      dados.statusFilaTasy = "registrada";
      await db.query(
        "UPDATE portal.surgical_appointments SET dados=$2::jsonb,updated_at=now() WHERE id=$1",
        [id, JSON.stringify(dados)],
      );
      return id;
    },
    cancelSurgicalAppointment: async (input, user) => {
      const value = parse(idInput, input);
      await db.transaction(async (tx) => {
        const target = await tx.query(
          "SELECT id,status FROM portal.surgical_appointments WHERE id=$1 AND doctor_user_id=$2 FOR UPDATE",
          [value.id, user.id],
        );
        if (!target.rows.length)
          throw new ApiError(
            404,
            "NOT_FOUND",
            "Solicitação não encontrada ou você não tem permissão para cancelá-la.",
          );
        if (target.rows[0].status === "cancelado")
          throw new ApiError(409, "ALREADY_CANCELLED", "Esta solicitação já está cancelada.");
        await tx.query(
          "UPDATE portal.surgical_appointments SET status='cancelado',updated_at=now() WHERE id=$1",
          [value.id],
        );
      });
      return null;
    },
    updatePatientPhone: async (input, user) => {
      allowed(user, ["Médico", "Administrador", "Comercial", "Custos"]);
      const value = parse(
        z
          .object({
            id: uuid,
            telefone: z.string().max(40),
            anterior: z.string().max(40),
            anteriorTasy: z.string().max(40).optional(),
          })
          .strict(),
        input,
      );
      return db.transaction(async (tx) => {
        const row = await getAccessible(tx, value.id, user, true, true);
        if (row.data.paciente.telefone !== value.anterior)
          throw new ApiError(409, "RECORD_CHANGED", "O telefone foi alterado. Atualize a página.");
        if (!syncPatientPhone || !row.data.tasy?.cdPessoaFisica)
          throw new ApiError(
            503,
            "TASY_DISABLED",
            "O paciente precisa estar vinculado ao Tasy para atualizar o telefone.",
          );
        await syncPatientPhone(
          {
            cdPessoaFisica: row.data.tasy.cdPessoaFisica,
            nrCpf: row.data.paciente.cpf.replace(/\D/g, ""),
            telefone: value.telefone,
            anterior: value.anteriorTasy ?? value.anterior,
          },
          user,
          tx,
        );
        await tx.query(
          "UPDATE portal.requests SET data=jsonb_set(data,'{paciente,telefone}',to_jsonb($2::text)),updated_at=now() WHERE id=$1",
          [value.id, value.telefone],
        );
        await event(tx, value.id, user, "Telefone do paciente atualizado no Tasy");
        return null;
      });
    },
    editRequest: async (input, user) => {
      const value = parse(
        z
          .object({
            id: uuid,
            telefone: z.string().max(40),
            observacoes: text,
            anterior: z.object({ telefone: z.string(), observacoes: z.string() }).strict(),
          })
          .strict(),
        input,
      );
      return db.transaction(async (tx) => {
        const row = await getAccessible(tx, value.id, user, true);
        if (row.status === "concluido")
          throw new ApiError(409, "INVALID_STATE", "Orçamento concluído não pode ser editado.");
        if (
          row.data.paciente.telefone !== value.anterior.telefone ||
          row.data.observacoes !== value.anterior.observacoes
        )
          throw new ApiError(
            409,
            "RECORD_CHANGED",
            "O orçamento foi alterado. Atualize a página antes de editar.",
          );
        if (user.perfil === "Médico" && value.observacoes !== row.data.observacoes)
          throw new ApiError(
            403,
            "FORBIDDEN",
            "O médico pode editar somente o telefone nesta ação.",
          );
        if (value.telefone !== row.data.paciente.telefone && row.data.tasy?.cdPessoaFisica) {
          if (!syncPatientPhone)
            throw new ApiError(503, "TASY_DISABLED", "Conecte ao Tasy para atualizar o telefone.");
          await syncPatientPhone(
            {
              cdPessoaFisica: row.data.tasy.cdPessoaFisica,
              nrCpf: row.data.paciente.cpf.replace(/\D/g, ""),
              telefone: value.telefone,
              anterior: value.anterior.telefone,
            },
            user,
            tx,
          );
        }
        const data = {
          ...(tasyManaged ? { tasyGerenciado: true } : {}),
          ...row.data,
          paciente: { ...row.data.paciente, telefone: value.telefone },
          observacoes: value.observacoes,
        };
        await tx.query("UPDATE portal.requests SET data=$2::jsonb,updated_at=now() WHERE id=$1", [
          value.id,
          JSON.stringify(data),
        ]);
        await event(
          tx,
          value.id,
          user,
          "Orçamento editado",
          JSON.stringify({
            anterior: value.anterior,
            novo: { telefone: value.telefone, observacoes: value.observacoes },
          }),
        );
        return null;
      });
    },
    deactivateRequest: async (input, user) => {
      const value = parse(
        z.object({ id: uuid, motivo: z.string().trim().min(3).max(500) }).strict(),
        input,
      );
      return db.transaction(async (tx) => {
        await getAccessible(tx, value.id, user, true);
        await tx.query(
          `UPDATE portal.requests SET data=data || '{"inativo":true}'::jsonb,updated_at=now() WHERE id=$1`,
          [value.id],
        );
        await event(tx, value.id, user, "Orçamento inativado", value.motivo);
        return null;
      });
    },
    deleteRequest: async (input, user) => {
      allowed(user, ["Administrador"]);
      const value = parse(
        z.object({ id: uuid, motivo: z.string().trim().min(3).max(500) }).strict(),
        input,
      );
      return db.transaction(async (tx) => {
        // Logical deletion preserves audit records. Inactive requests may also be deleted.
        await getAccessible(tx, value.id, user);
        await tx.query("SELECT id FROM portal.requests WHERE id=$1 FOR UPDATE", [value.id]);
        if (
          (
            await tx.query("SELECT request_id FROM portal.tasy_exports WHERE request_id=$1", [
              value.id,
            ])
          ).rows.length
        )
          throw new ApiError(409, "EXPORT_FROZEN", "Envio Tasy iniciado; exclusão bloqueada.");
        const result = await tx.query(
          `UPDATE portal.requests SET data=data || '{"excluido":true,"inativo":true}'::jsonb,updated_at=now() WHERE id=$1 AND COALESCE(data->>'excluido','false') <> 'true' RETURNING id`,
          [value.id],
        );
        if (!result.rows.length) throw new ApiError(404, "NOT_FOUND", "Orçamento não encontrado.");
        await event(tx, value.id, user, "Orçamento excluído", value.motivo);
        return null;
      });
    },
    listRequests: async (input, user) => {
      const paging = parse(
        z
          .object({
            offset: z.number().int().min(0).default(0),
            limit: z.number().int().min(1).max(200).default(200),
          })
          .strict(),
        input,
      );
      const result = await db.query(
        `SELECT * FROM portal.requests
        WHERE ${requestScope("$1", "$2")}
        AND COALESCE(data->>'inativo','false') <> 'true'
        AND COALESCE(data->>'excluido','false') <> 'true'
        ORDER BY created_at DESC, id LIMIT $3 OFFSET $4`,
        [user.perfil, user.id, paging.limit, paging.offset],
      );
      return result.rows.map((row) => rowDto(row, user));
    },
    getRequest: async (input, user) =>
      rowDto(await getAccessible(db, parse(idInput, input).id, user), user),
    createRequest: async (input, user) => {
      if (user.perfil === "Gerais")
        throw new ApiError(
          403,
          "FORBIDDEN",
          "O perfil Gerais pode visualizar orçamentos, mas não criá-los.",
        );
      const value = parse(newRequest, input);
      const existingRequest = async (queryDb) => {
        if (!value.requestKey) return null;
        const existing = (
          await queryDb.query("SELECT id,created_by FROM portal.requests WHERE id=$1", [
            value.requestKey,
          ])
        ).rows[0];
        if (existing && existing.created_by !== user.id)
          throw new ApiError(409, "REQUEST_KEY_CONFLICT", "Chave de solicitação já utilizada.");
        return existing?.id ?? null;
      };
      const previousId = await existingRequest(db);
      if (previousId) return previousId;
      if (
        (user.perfil === "Médico" && value.origem !== "medico") ||
        (user.perfil === "Comercial" && value.origem !== "comercial")
      ) {
        throw new ApiError(403, "FORBIDDEN", "Origem do orçamento incompatível com seu perfil.");
      }
      // Médico solicitante: o próprio médico, o escolhido por Comercial/Administrador
      // ou, para a Secretária, obrigatoriamente um dos médicos atribuídos a ela.
      const secretaria = user.perfil === "Secretária";
      if (secretaria && value.origem !== "medico")
        throw new ApiError(403, "FORBIDDEN", "Origem do orçamento incompatível com seu perfil.");
      if (user.perfil === "Médico" && value.medicoUserId && value.medicoUserId !== user.id)
        throw new ApiError(
          403,
          "FORBIDDEN",
          "O médico cria orçamentos apenas em seu próprio nome.",
        );
      if (secretaria && !value.medicoUserId)
        throw new ApiError(400, "INVALID_INPUT", "Selecione o médico solicitante.");
      let solicitante = null;
      if (value.medicoUserId && user.perfil !== "Médico") {
        solicitante = (
          await db.query(
            `SELECT id,nome FROM portal.users WHERE id=$1 AND perfil='Médico' AND ativo=true
            AND ($2 <> 'Secretária' OR id IN
              (SELECT doctor_id FROM portal.secretary_doctors WHERE secretary_id=$3))`,
            [value.medicoUserId, user.perfil, user.id],
          )
        ).rows[0];
        if (!solicitante)
          throw new ApiError(
            secretaria ? 403 : 400,
            secretaria ? "FORBIDDEN" : "INVALID_INPUT",
            secretaria
              ? "Este médico não está atribuído a você."
              : "Médico solicitante inválido ou inativo.",
          );
      }
      if (calculateQuote && !value.tasy)
        throw new ApiError(
          400,
          "TASY_SELECTION_REQUIRED",
          "Selecione paciente, convênio, categoria e procedimentos do Tasy.",
        );
      const referencia = calculateQuote ? await calculateQuote(value.tasy, user, value.cpf) : null;
      return db.transaction(async (tx) => {
        if (value.origem === "medico" && value.email && value.tasy) {
          if (!syncPatientEmail)
            throw new ApiError(
              503,
              "TASY_DISABLED",
              "Conecte ao Tasy para registrar o e-mail do paciente.",
            );
          await syncPatientEmail(
            { cdPessoaFisica: value.tasy.cdPessoaFisica, nrCpf: value.cpf, email: value.email },
            user,
            tx,
          );
        }
        if (value.telefoneAnterior !== undefined && value.telefone !== value.telefoneAnterior) {
          if (!value.tasy || !syncPatientPhone)
            throw new ApiError(503, "TASY_DISABLED", "Conecte ao Tasy para atualizar o telefone.");
          await syncPatientPhone(
            {
              cdPessoaFisica: value.tasy.cdPessoaFisica,
              nrCpf: value.cpf,
              telefone: value.telefone,
              anterior: value.telefoneAnterior,
            },
            user,
            tx,
          );
        }
        const seq = await tx.query("SELECT nextval('portal.request_numbers')::text AS value");
        const numero = `SOL-${new Date().getUTCFullYear()}-${seq.rows[0].value.padStart(6, "0")}`;
        const data = {
          paciente: {
            nome: value.nome,
            cpf: value.cpf,
            telefone: value.telefone,
            nascimento: fmtDate(value.nascimento),
            email: value.email ?? "",
          },
          solicitante: user.nome,
          origemSolicitacao: value.origem,
          medico: solicitante?.nome ?? (value.origem === "medico" ? user.nome : "—"),
          crm: "",
          especialidade: value.especialidade || "",
          tipoConsulta: value.tipoConsulta || "",
          dataDesejada: fmtDate(value.dataDesejada),
          observacoes: value.observacoes || "",
          honorariosMedicos: null,
          diaria: null,
          cti: null,
          fisioterapia: null,
          tempoBloco: "",
          opme: "",
          anatomoPatologico: "",
          reservaSangue: "",
          equipeMultidisciplinar: "",
          obsMedico: "",
          valorHospitalar: null,
          obsComercial: "",
          dataAprovacao: null,
          honorariosSolicitados: value.medico?.honorariosMedicos ?? null,
          ...value.medico,
          ...(referencia
            ? {
                precificacao: { referencia, revisao: 1, ajustes: [] },
                honorariosMedicos: value.medico?.honorariosMedicos ?? referencia.honorarios,
                valorHospitalar: referencia.hospitalar,
                diaria: null,
                cti: null,
              }
            : {}),
          ...(value.tasy ? { tasy: value.tasy } : {}),
        };
        const result = await tx.query(
          `INSERT INTO portal.requests(numero,created_by,assigned_to,status,data,id)
          VALUES ($1,$2,$3,$4,$5::jsonb,COALESCE($6::uuid,gen_random_uuid())) ON CONFLICT(id) DO NOTHING RETURNING id`,
          [
            numero,
            user.id,
            solicitante?.id ?? (value.origem === "medico" ? user.id : null),
            tasyManaged ? "aguardando_cotacao" : "em_analise",
            JSON.stringify(data),
            value.requestKey ?? null,
          ],
        );
        if (!result.rows.length) return await existingRequest(tx);
        const id = result.rows[0].id;
        await event(
          tx,
          id,
          user,
          "Solicitação criada",
          JSON.stringify({
            nomeUsuario: user.nome,
            nmUsuario: calculateQuote ? await auditIdentity(user, tx) : null,
            novo: value,
            dataHora: new Date().toISOString(),
          }),
        );
        if (value.medico) await event(tx, id, user, "Honorários preenchidos");
        if (enqueueExport) await enqueueExport(tx, id, user);
        if (enqueueNewEmail) await enqueueNewEmail(tx, id, user);
        return id;
      });
    },
    calculateRequest: async (input, user) => {
      requireCustos(user);
      const { id } = parse(idInput, input);
      const before = await getAccessible(db, id, user);
      if (before.data.precificacao?.referencia.completo)
        throw new ApiError(409, "ALREADY_PRICED", "A referência original já foi registrada.");
      if (!calculateQuote || !before.data.tasy)
        throw new ApiError(
          409,
          "TASY_SELECTION_REQUIRED",
          "Este orçamento não possui os itens necessários para calcular no Tasy.",
        );
      if (
        !before.data.precificacao &&
        [
          before.data.honorariosMedicos,
          before.data.valorHospitalar,
          before.data.diaria,
          before.data.cti,
        ].some((v) => v != null)
      )
        throw new ApiError(
          409,
          "EXISTING_VALUES",
          "Orçamento já possui valores informados; crie um novo orçamento para preservar o histórico.",
        );
      const referencia = await calculateQuote(before.data.tasy, user, before.data.paciente.cpf);
      return db.transaction(async (tx) => {
        const row = await getAccessible(tx, id, user, true);
        if (JSON.stringify(row.data) !== JSON.stringify(before.data))
          throw new ApiError(409, "RECORD_CHANGED", "Atualize o orçamento e tente novamente.");
        const data = {
          ...row.data,
          precificacao: {
            referencia,
            revisao: (row.data.precificacao?.revisao ?? 0) + 1,
            ajustes: [],
            confirmacoesZero: row.data.precificacao?.confirmacoesZero ?? [],
            referenciasAnteriores: [
              ...(row.data.precificacao?.referenciasAnteriores ?? []),
              ...(row.data.precificacao ? [row.data.precificacao.referencia] : []),
            ],
          },
          honorariosMedicos:
            row.data.honorariosMedicos ?? row.data.honorariosSolicitados ?? referencia.honorarios,
          valorHospitalar: referencia.hospitalar,
          diaria: null,
          cti: null,
        };
        await tx.query(
          "UPDATE portal.requests SET data=$2::jsonb,status=$3,updated_at=now() WHERE id=$1",
          [id, JSON.stringify(data), "em_analise"],
        );
        await event(tx, id, user, "Referência Tasy calculada", JSON.stringify(referencia));
        return null;
      });
    },
    confirmZeroPrice: async (input, user) => {
      requireCustos(user);
      const v = parse(
        z
          .object({
            id: uuid,
            revisao: z.number().int().positive(),
            item: z
              .object({
                tipo: z.enum(["procedimento", "material"]),
                codigo: z.string().regex(/^\d{1,15}$/),
                origem: z
                  .string()
                  .regex(/^\d{1,15}$/)
                  .optional(),
              })
              .strict(),
            motivo: z.string().trim().min(5).max(1000),
          })
          .strict(),
        input,
      );
      return db.transaction(async (tx) => {
        const row = await getAccessible(tx, v.id, user, true);
        const pricing = row.data.precificacao;
        if (!pricing || pricing.revisao !== v.revisao)
          throw new ApiError(
            409,
            "RECORD_CHANGED",
            "Atualize o orçamento antes de confirmar o preço.",
          );
        const referencia = confirmZeroReference(pricing.referencia, v.item);
        const confirmation = {
          item: v.item,
          valor: 0,
          motivo: v.motivo,
          usuarioId: user.id,
          nomeUsuario: user.nome,
          nmUsuario: await auditIdentity(user, tx),
          dataHora: new Date().toISOString(),
          revisao: v.revisao,
        };
        const data = {
          ...row.data,
          honorariosMedicos:
            row.data.honorariosMedicos ?? row.data.honorariosSolicitados ?? referencia.honorarios,
          valorHospitalar: referencia.hospitalar,
          precificacao: {
            ...pricing,
            referencia,
            revisao: pricing.revisao + 1,
            referenciasAnteriores: [...(pricing.referenciasAnteriores ?? []), pricing.referencia],
            confirmacoesZero: [...(pricing.confirmacoesZero ?? []), confirmation],
          },
        };
        await tx.query(
          "UPDATE portal.requests SET data=$2::jsonb,status=$3,updated_at=now() WHERE id=$1",
          [v.id, JSON.stringify(data), "em_analise"],
        );
        await event(tx, v.id, user, "Preço zero confirmado", JSON.stringify(confirmation));
        return null;
      });
    },
    adjustPrices: async (input, user) => {
      requireCustos(user);
      const v = parse(
        z
          .object({
            id: uuid,
            revisao: z.number().int().positive(),
            honorarios: money.refine((v) => v !== null),
            hospitalar: money.refine((v) => v !== null),
            motivo: z.string().trim().min(5).max(1000),
          })
          .strict(),
        input,
      );
      return db.transaction(async (tx) => {
        const row = await getAccessible(tx, v.id, user, true);
        const pricing = row.data.precificacao;
        if (!pricing?.referencia.completo)
          throw new ApiError(
            409,
            "INCOMPLETE_PRICE",
            "Resolva as referências sem preço antes de negociar o total.",
          );
        if (pricing.revisao !== v.revisao)
          throw new ApiError(
            409,
            "RECORD_CHANGED",
            "Valores alterados por outro usuário. Atualize a página.",
          );
        const round = (n) => Math.round(n * 100) / 100;
        const novo = { honorarios: round(v.honorarios), hospitalar: round(v.hospitalar) };
        const anterior = {
          honorarios: row.data.honorariosMedicos,
          hospitalar: row.data.valorHospitalar,
        };
        if (novo.honorarios === anterior.honorarios && novo.hospitalar === anterior.hospitalar)
          throw new ApiError(400, "UNCHANGED", "Informe uma alteração de valor.");
        const adjustment = {
          anterior,
          novo,
          motivo: v.motivo,
          usuarioId: user.id,
          nomeUsuario: user.nome,
          nmUsuario: await auditIdentity(user, tx),
          dataHora: new Date().toISOString(),
        };
        const data = {
          ...row.data,
          honorariosMedicos: novo.honorarios,
          valorHospitalar: novo.hospitalar,
          precificacao: {
            ...pricing,
            revisao: pricing.revisao + 1,
            ajustes: [...pricing.ajustes, adjustment],
          },
        };
        await tx.query("UPDATE portal.requests SET data=$2::jsonb,updated_at=now() WHERE id=$1", [
          v.id,
          JSON.stringify(data),
        ]);
        await event(tx, v.id, user, "Valores ajustados", JSON.stringify(adjustment));
        return null;
      });
    },
    saveDoctorFees: async (input, user) => {
      allowed(user, ["Administrador", "Médico"]);
      const value = parse(z.object({ id: uuid, input: fees }).strict(), input);
      await db.transaction(async (tx) => {
        const row = await getAccessible(tx, value.id, user, true);
        if (row.data.precificacao)
          throw new ApiError(
            409,
            "AUDIT_REQUIRED",
            "Use Ajustar valores com justificativa para este orçamento.",
          );
        if (row.status === "concluido")
          throw new ApiError(
            409,
            "INVALID_STATE",
            "Orçamento concluído não pode receber novos honorários.",
          );
        await tx.query(
          "UPDATE portal.requests SET data = data || $1::jsonb, status = 'em_analise', updated_at = now() WHERE id = $2",
          [JSON.stringify(value.input), value.id],
        );
        await event(tx, value.id, user, "Honorários preenchidos");
      });
      return null;
    },
    saveHospitalValue: async (input, user) => {
      requireCustos(user);
      const value = parse(z.object({ id: uuid, valor: money, obs: text }).strict(), input);
      if (value.valor === null)
        throw new ApiError(400, "INVALID_INPUT", "Informe o valor hospitalar.");
      await db.transaction(async (tx) => {
        const row = await getAccessible(tx, value.id, user, true);
        if (row.data.precificacao)
          throw new ApiError(
            409,
            "AUDIT_REQUIRED",
            "Use Ajustar valores com justificativa para este orçamento.",
          );
        if (row.status === "concluido")
          throw new ApiError(
            409,
            "INVALID_STATE",
            "O orçamento deve aguardar o Comercial para ser concluído.",
          );
        await tx.query(
          "UPDATE portal.requests SET data = data || $1::jsonb, status = 'em_analise', updated_at = now() WHERE id = $2",
          [
            JSON.stringify({
              valorHospitalar: value.valor,
              obsComercial: value.obs,
              dataAprovacao: null,
            }),
            value.id,
          ],
        );
        await event(tx, value.id, user, "Valor hospitalar registrado por Custos");
      });
      return null;
    },
    assignDoctor: async (input, user) => {
      allowed(user, ["Administrador", "Comercial"]);
      const value = parse(z.object({ id: uuid, userId: uuid }).strict(), input);
      await db.transaction(async (tx) => {
        const row = await getAccessible(tx, value.id, user, true);
        if (!["aguardando_medico", "em_analise"].includes(row.status))
          throw new ApiError(
            409,
            "INVALID_STATE",
            "Só é possível atribuir orçamentos aguardando médico.",
          );
        const doctor = await tx.query(
          "SELECT id,nome FROM portal.users WHERE id=$1 AND perfil='Médico' AND ativo=true",
          [value.userId],
        );
        if (!doctor.rows.length)
          throw new ApiError(400, "INVALID_INPUT", "Usuário médico não encontrado.");
        await tx.query(
          "UPDATE portal.requests SET assigned_to=$1, data=data || $2::jsonb, updated_at=now() WHERE id=$3",
          [value.userId, JSON.stringify({ medico: doctor.rows[0].nome }), value.id],
        );
        await event(tx, value.id, user, "Solicitação enviada ao médico");
      });
      return null;
    },
    getTimeline: async (input, user) => {
      const { id } = parse(idInput, input);
      const request = await getAccessible(db, id, user);
      const result = await db.query(
        "SELECT titulo,descricao,created_at FROM portal.events WHERE request_id=$1 ORDER BY created_at,id",
        [id],
      );
      return result.rows.map((row) => ({
        titulo: row.titulo,
        descricao:
          !isCustos(user) &&
          request.status !== "concluido" &&
          !(
            request.data.tasyGerenciado &&
            ["em_aprovacao", "aguardando_pagamento"].includes(request.status)
          )
            ? "Movimentação registrada; detalhes financeiros disponíveis após aprovação."
            : row.descricao,
        data: fmtTime(row.created_at),
        concluido: true,
      }));
    },
    listDoctors: async (_input, user) =>
      (
        await db.query(
          `SELECT id,nome,'' AS crm,'' AS especialidade,ativo,0 AS solicitacoes FROM portal.users
          WHERE perfil='Médico' AND ativo=true
          AND ($1 <> 'Secretária' OR id IN
            (SELECT doctor_id FROM portal.secretary_doctors WHERE secretary_id=$2))
          ORDER BY nome`,
          [user.perfil, user.id],
        )
      ).rows,
    listUsers: async (_input, user) => {
      allowed(user, ["Administrador"]);
      const result = await db.query(
        `SELECT u.id,u.nome,u.email,u.perfil,u.auth_source AS "authSource",u.ad_login AS "adLogin",u.portal_access_ready AS "portalAccessReady",u.ativo,u.ultimo_acesso,l.nm_usuario AS "nmUsuario",
        COALESCE((SELECT json_agg(sd.doctor_id) FROM portal.secretary_doctors sd WHERE sd.secretary_id=u.id),'[]'::json) AS "medicoIds",
        (l.principal->>'tasyProfile')::int AS "cdPerfil",(l.principal->>'tasyEstablishment')::int AS "cdEstabelecimento",
        (l.principal->>'allPessoaFisica')::boolean AS "consultarTodosPacientes",(l.principal->>'canCreatePessoaFisica')::boolean AS "cadastrarPacientes"
        FROM portal.users u LEFT JOIN portal.tasy_user_links l ON l.user_id=u.id ORDER BY u.nome`,
      );
      return result.rows.map(({ ultimo_acesso, ...row }) => ({
        ...row,
        ultimoAcesso: fmtTime(ultimo_acesso),
      }));
    },
    getMyTasyOptions: async (_input, user) => {
      if (!getTasyUserOptions)
        throw new ApiError(503, "TASY_DISABLED", "A consulta ao Tasy não está habilitada.");
      const current = await db.query(
        "SELECT nm_usuario,principal FROM portal.tasy_user_links WHERE user_id=$1",
        [user.id],
      );
      const currentLink = current.rows[0];
      if (!currentLink && user.auth_source !== "ad")
        throw new ApiError(403, "FORBIDDEN", "Sua conta ainda não possui vínculo com o Tasy.");
      const nmUsuario = currentLink?.nm_usuario ?? tasyUsernameForDirectoryLogin(user.ad_login);
      const options = await getTasyUserOptions(nmUsuario);
      return {
        ...options,
        selectedProfile: currentLink?.principal?.tasyProfile ?? null,
        selectedEstablishment: currentLink?.principal?.tasyEstablishment ?? null,
      };
    },
    saveMyTasyLink: async (input, user) => {
      const value = parse(
        z
          .object({
            cdPerfil: z.number().int().positive(),
            cdEstabelecimento: z.number().int().positive(),
          })
          .strict(),
        input,
      );
      if (!validateTasyLink)
        throw new ApiError(
          503,
          "TASY_DISABLED",
          "A validação de acesso ao Tasy não está habilitada.",
        );
      const current = await db.query(
        "SELECT nm_usuario,principal FROM portal.tasy_user_links WHERE user_id=$1",
        [user.id],
      );
      const currentLink = current.rows[0];
      if (currentLink)
        throw new ApiError(
          403,
          "TASY_ACCESS_CHANGE_DISABLED",
          "A troca de perfil e estabelecimento Tasy está temporariamente desabilitada.",
        );
      if (!currentLink && user.auth_source !== "ad")
        throw new ApiError(403, "FORBIDDEN", "Sua conta ainda não possui vínculo com o Tasy.");
      const nmUsuario = currentLink?.nm_usuario ?? tasyUsernameForDirectoryLogin(user.ad_login);
      const consultarTodosPacientes = currentLink?.principal?.allPessoaFisica === true;
      const cadastrarPacientes = currentLink?.principal?.canCreatePessoaFisica === true;
      const link = await validateTasyLink({
        nmUsuario,
        cdPerfil: value.cdPerfil,
        cdEstabelecimento: value.cdEstabelecimento,
        consultarTodosPacientes,
        cadastrarPacientes,
      });
      const principal = principalForLink({
        ...link,
        ...value,
        consultarTodosPacientes,
        cadastrarPacientes,
      });
      await db.transaction(async (tx) => {
        const target = await tx.query("SELECT id FROM portal.users WHERE id=$1 FOR UPDATE", [
          user.id,
        ]);
        if (!target.rows.length) throw new ApiError(404, "NOT_FOUND", "Usuário não encontrado.");
        const existing = await tx.query(
          "SELECT user_id FROM portal.tasy_user_links WHERE user_id=$1 FOR UPDATE",
          [user.id],
        );
        if (existing.rows.length)
          throw new ApiError(
            403,
            "TASY_ACCESS_CHANGE_DISABLED",
            "A troca de perfil e estabelecimento Tasy está temporariamente desabilitada.",
          );
        await storeLink(tx, user.id, principal, user.id);
      });
      return {
        needsTasyLink: false,
        needsPortalApproval: user.portal_access_ready !== true,
        tasyLinked: true,
      };
    },
    createUser: async (input, user) => {
      allowed(user, ["Administrador"]);
      if (input?.authSource === "ad") {
        if (!directoryEnabled)
          throw new ApiError(
            503,
            "DIRECTORY_DISABLED",
            "Configure a autenticação LDAPS antes de cadastrar usuários da rede.",
          );
        const account = parse(
          userSchema
            .extend({
              authSource: z.literal("ad"),
              adLogin: z.string().trim().min(1).max(254),
              senha: z.never().optional(),
            })
            .strict(),
          input,
        );
        await createUser(db, account);
        return null;
      }
      const value = parse(
        userSchema
          .extend({ authSource: z.literal("portal").default("portal"), ...linkFields, medicoIds })
          .strict(),
        input,
      );
      if (!validateTasyLink)
        throw new ApiError(
          503,
          "TASY_DISABLED",
          "Configure a conexao Tasy para validar o cadastro.",
        );
      const {
        nmUsuario,
        cdPerfil,
        cdEstabelecimento,
        consultarTodosPacientes,
        cadastrarPacientes,
        medicoIds: assigned,
        ...account
      } = value;
      const link = await validateTasyLink({
        nmUsuario,
        cdPerfil,
        cdEstabelecimento,
        consultarTodosPacientes,
        cadastrarPacientes,
      });
      await db.transaction(async (tx) => {
        const created = await createUser(tx, account);
        await setSecretaryDoctors(tx, created.id, account.perfil, assigned ?? []);
        await storeLink(tx, created.id, principalForLink({ ...value, ...link }), user.id);
      });
      return null;
    },
    updateUser: async (input, user) => {
      allowed(user, ["Administrador"]);
      const value = parse(
        z
          .object({
            id: uuid,
            nome: z.string().trim().min(1).max(120),
            email: z
              .string()
              .trim()
              .email()
              .max(254)
              .transform((s) => s.toLowerCase()),
            perfil: z.enum([
              "Administrador",
              "Comercial",
              "Médico",
              "Custos",
              "Gerais",
              "Secretária",
            ]),
            medicoIds,
            authSource: z.literal("ad").optional(),
            adLogin: z.string().trim().min(1).max(254).optional(),
          })
          .strict(),
        input,
      );
      if (value.authSource === "ad") {
        if (!directoryEnabled)
          throw new ApiError(
            503,
            "DIRECTORY_DISABLED",
            "A autenticação LDAPS ainda não está habilitada.",
          );
        if (!value.adLogin)
          throw new ApiError(400, "INVALID_INPUT", "Informe o usuário de rede (AD).");
      }
      await db.transaction(async (tx) => {
        const result = await tx.query(
          `UPDATE portal.users SET nome=$2,email=$3,perfil=$4,
        auth_source=CASE WHEN $5::text='ad' THEN 'ad' ELSE auth_source END,
        password_hash=CASE WHEN $5::text='ad' THEN NULL ELSE password_hash END,
        ad_login=CASE WHEN $5::text='ad' THEN LOWER($6) ELSE ad_login END,
        portal_access_ready=true
        WHERE id=$1 RETURNING id`,
          [
            value.id,
            value.nome,
            value.email,
            value.perfil,
            value.authSource ?? null,
            value.adLogin ?? null,
          ],
        );
        if (!result.rows.length) throw new ApiError(404, "NOT_FOUND", "Usuario nao encontrado.");
        await setSecretaryDoctors(tx, value.id, value.perfil, value.medicoIds);
      });
      return null;
    },
    deleteUser: async (input, user) => {
      allowed(user, ["Administrador"]);
      const value = parse(idInput, input);
      if (value.id === user.id)
        throw new ApiError(409, "SELF_DELETE", "Não é possível excluir o próprio usuário.");
      await db.transaction(async (tx) => {
        await tx.exec("LOCK TABLE portal.users IN EXCLUSIVE MODE");
        const target = await tx.query(
          "SELECT id,perfil,ativo FROM portal.users WHERE id=$1 FOR UPDATE",
          [value.id],
        );
        if (!target.rows.length) throw new ApiError(404, "NOT_FOUND", "Usuário não encontrado.");
        if (!target.rows[0].ativo)
          throw new ApiError(409, "USER_INACTIVE", "Este usuário já está inativo.");
        if (target.rows[0].perfil === "Administrador") {
          const admins = await tx.query(
            "SELECT count(*)::int AS total FROM portal.users WHERE perfil='Administrador' AND ativo=true",
          );
          if (admins.rows[0].total <= 1)
            throw new ApiError(
              409,
              "LAST_ADMIN",
              "Não é possível excluir o último administrador ativo.",
            );
        }
        await tx.query("UPDATE portal.users SET ativo=false WHERE id=$1", [value.id]);
        await tx.query("DELETE FROM portal.sessions WHERE user_id=$1", [value.id]);
      });
      return null;
    },
    activateUser: async (input, user) => {
      allowed(user, ["Administrador"]);
      const value = parse(idInput, input);
      const result = await db.query(
        "UPDATE portal.users SET ativo=true WHERE id=$1 AND ativo=false RETURNING id",
        [value.id],
      );
      if (!result.rows.length) {
        const target = await db.query("SELECT id,ativo FROM portal.users WHERE id=$1", [value.id]);
        if (!target.rows.length) throw new ApiError(404, "NOT_FOUND", "Usuário não encontrado.");
        throw new ApiError(409, "USER_ACTIVE", "Este usuário já está ativo.");
      }
      return null;
    },
    saveUserTasyLink: async (input, user) => {
      allowed(user, ["Administrador"]);
      const value = parse(z.object({ id: uuid, ...linkFields }).strict(), input);
      if (!validateTasyLink)
        throw new ApiError(
          503,
          "TASY_DISABLED",
          "Configure a conexao Tasy para validar o cadastro.",
        );
      const link = await validateTasyLink(value);
      await db.transaction(async (tx) => {
        const target = await tx.query("SELECT id FROM portal.users WHERE id=$1 FOR UPDATE", [
          value.id,
        ]);
        if (!target.rows.length) throw new ApiError(404, "NOT_FOUND", "Usuario nao encontrado.");
        await storeLink(tx, value.id, principalForLink({ ...value, ...link }), user.id);
      });
      return null;
    },
    getSettings: async () =>
      (await db.query("SELECT data FROM portal.settings WHERE id=1")).rows[0].data,
    saveSettings: async (input, user) => {
      allowed(user, ["Administrador"]);
      await db.query("UPDATE portal.settings SET data=$1::jsonb WHERE id=1", [
        JSON.stringify(parse(settings, input)),
      ]);
      return null;
    },
  };
  return async (name, input, user) => {
    if (!Object.hasOwn(handlers, name))
      throw new ApiError(404, "NOT_FOUND", "Operação inexistente.");
    try {
      return await handlers[name](input, user);
    } catch (error) {
      if (error.code === "23505")
        throw new ApiError(409, "ALREADY_EXISTS", "Já existe um cadastro com esses dados.");
      throw error;
    }
  };
}
