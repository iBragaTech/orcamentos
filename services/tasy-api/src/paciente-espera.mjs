import { z } from "zod";
import { ApiError } from "./errors.mjs";
import { preparePersonWrite } from "./pessoa-fisica.mjs";

const code = z.string().regex(/^\d{1,15}$/);
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  .refine((value) => {
    const [date, time] = value.split("T");
    const parsed = new Date(`${date}T${time}:00Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 16) === `${date}T${time}`;
  }, "Data prevista de internação inválida.");

const dateInThreeMonths = (value) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type)?.value;
  const [year, month, day] = [Number(part("year")), Number(part("month")), Number(part("day"))];
  const today = new Date(Date.UTC(year, month - 1, day));
  const target = new Date(Date.UTC(year, month + 2, 1));
  const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const maxDate = `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(day, maxDay)).padStart(2, "0")}`;
  return value.slice(0, 10) >= today.toISOString().slice(0, 10) && value.slice(0, 10) <= maxDate;
};

export const pacienteEsperaOperation = {
  kind: "write",
  schema: z
    .object({
      nrCpf: z.string().regex(/^\d{11}$/),
      cdConvenio: code,
      nrSeqProcInterno: code,
      dtPrevistaInternacao: localDateTime,
      numeroSolicitacaoPortal: z.string().regex(/^CIR-\d{4}-\d{6,}$/).max(30),
    })
    .strict(),
  authorize: ({ principal }) =>
    principal.enabled === true &&
    principal.operations.includes("pacientes-espera.criar") &&
    Boolean(principal.tasyUsername && principal.tasyProfile && principal.tasyEstablishment),
  execute: async ({ connection, input, principal }) => {
    if (!dateInThreeMonths(input.dtPrevistaInternacao))
      throw new ApiError(400, "DATE_TOO_FAR", "O agendamento deve ocorrer em até 3 meses.");
    await preparePersonWrite(connection, principal);

    const dsObservacao = `Solicitação cirúrgica gerada pelo portal ${input.numeroSolicitacaoPortal}`;

    const patient = await connection.execute(
      `SELECT cd_pessoa_fisica AS "cdPessoaFisica"
         FROM TASY.pessoa_fisica
        WHERE nr_cpf=:nrCpf AND ROWNUM <= 2`,
      { nrCpf: input.nrCpf },
      { maxRows: 2 },
    );
    if (!patient.rows?.length)
      throw new ApiError(404, "PATIENT_NOT_FOUND", "Paciente não encontrado no Tasy pelo CPF informado.");
    if (patient.rows.length !== 1)
      throw new ApiError(409, "AMBIGUOUS_PATIENT", "Há mais de um paciente com este CPF no Tasy.");

    const convenio = await connection.execute(
      `SELECT cd_convenio AS "cdConvenio" FROM TASY.convenio
        WHERE cd_convenio=:cdConvenio AND ie_situacao='A'`,
      { cdConvenio: Number(input.cdConvenio) },
      { maxRows: 2 },
    );
    if (convenio.rows?.length !== 1)
      throw new ApiError(409, "INVALID_CONVENIO", "O convênio não está ativo no Tasy.");

    const doctor = await connection.execute(
      `SELECT m.cd_pessoa_fisica AS "cdMedico"
         FROM TASY.usuario u
         JOIN TASY.medico m ON m.cd_pessoa_fisica=u.cd_pessoa_fisica
        WHERE LOWER(u.nm_usuario)=LOWER(:nmUsuario)
          AND u.ie_situacao='A' AND m.ie_situacao='A'`,
      { nmUsuario: principal.tasyUsername },
      { maxRows: 2 },
    );
    if (!doctor.rows?.length)
      throw new ApiError(
        409,
        "DOCTOR_NOT_FOUND",
        "O usuário Tasy vinculado não possui cadastro médico ativo para incluir na fila de espera.",
      );
    if (doctor.rows.length !== 1)
      throw new ApiError(409, "AMBIGUOUS_DOCTOR", "Há mais de um cadastro médico para o usuário Tasy.");

    const procedure = await connection.execute(
      `SELECT cd_procedimento AS "cdProcedimento",
              ie_origem_proced AS "ieOrigemProced"
         FROM TASY.proc_interno
        WHERE nr_sequencia=:nrSeqProcInterno AND ie_situacao='A'`,
      { nrSeqProcInterno: Number(input.nrSeqProcInterno) },
      { maxRows: 2 },
    );
    if (!procedure.rows?.length)
      throw new ApiError(409, "INVALID_PROCEDURE", "O procedimento interno não está ativo no Tasy.");
    if (procedure.rows.length !== 1)
      throw new ApiError(409, "AMBIGUOUS_PROCEDURE", "O procedimento interno não é único no Tasy.");
    if (procedure.rows[0].cdProcedimento == null || procedure.rows[0].ieOrigemProced == null)
      throw new ApiError(
        409,
        "PROCEDURE_NOT_LINKED",
        "O procedimento selecionado não possui código e origem vinculados no Tasy.",
      );

    await connection.execute(
      `INSERT INTO TASY.PACIENTE_ESPERA
        (nr_sequencia,cd_pessoa_fisica,nr_prioridade,dt_inclusao,dt_atualizacao,
         nm_usuario,cd_convenio,cd_medico,ie_situacao,cd_procedimento,
         ie_origem_proced,dt_prevista_internacao,ds_observacao)
       VALUES
        (TASY.PACIENTE_ESPERA_SEQ.NEXTVAL,:cdPessoaFisica,1,SYSDATE,SYSDATE,
         :nmUsuario,:cdConvenio,:cdMedico,'A',:cdProcedimento,
         :ieOrigemProced,TO_DATE(:dtPrevistaInternacao,'YYYY-MM-DD"T"HH24:MI'),:dsObservacao)`,
      {
        cdPessoaFisica: String(patient.rows[0].cdPessoaFisica),
        nmUsuario: principal.tasyUsername,
        cdConvenio: Number(input.cdConvenio),
        cdMedico: String(doctor.rows[0].cdMedico),
        cdProcedimento: Number(procedure.rows[0].cdProcedimento),
        ieOrigemProced: Number(procedure.rows[0].ieOrigemProced),
        dtPrevistaInternacao: input.dtPrevistaInternacao,
        dsObservacao,
      },
    );
    const sequence = await connection.execute(
      "SELECT TASY.PACIENTE_ESPERA_SEQ.CURRVAL AS \"nrSequencia\" FROM dual",
      {},
      { maxRows: 1 },
    );
    return { nrSequencia: String(sequence.rows[0].nrSequencia) };
  },
};
