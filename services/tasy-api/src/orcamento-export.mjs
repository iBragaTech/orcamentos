import { createHash } from "node:crypto";
import oracledb from "oracledb";
import { ApiError } from "./errors.mjs";
import { tasySelection } from "./orcamento-schema.mjs";
import { catalogoOperations } from "./catalogos.mjs";

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

async function calculateBudget(c, id, principal, primary) {
  await c.execute(
    `BEGIN
      TASY.CALCULAR_ORCAMENTO_PACIENTE(
        NM_USUARIO_P => :usuario,
        CD_ESTABELECIMENTO_P => :estab,
        NR_SEQ_ORCAMENTO_P => :orcamento
      );
    END;`,
    {
      usuario: principal.tasyUsername,
      estab: principal.tasyEstablishment,
      orcamento: Number(id),
    },
  );
  if (primary == null) return;
  const result = await c.execute(
    `SELECT vl_procedimento AS "vlProcedimento"
     FROM TASY.orcamento_paciente_proc
     WHERE nr_sequencia_orcamento=:id AND nr_sequencia=:itemId`,
    { id, itemId: primary },
  );
  if (result.rows?.length !== 1 || result.rows[0].vlProcedimento == null)
    throw new ApiError(
      409,
      "PROCEDURE_PRICE_NOT_CALCULATED",
      "O Tasy não confirmou o valor do procedimento após calcular o orçamento.",
    );
}

async function recordExportLog(c, { snapshot, principal, id, hash }) {
  const result = await c.execute(
    `INSERT INTO TASY."AEBMG_PAINEL_ORÇAMENTO_LOG"
     (NR_ORCAMENTO,ID_PORTAL,ID_USUARIO_PORTAL,NM_USUARIO,CD_ESTABELECIMENTO,
      CD_PERFIL,HASH_CONTEUDO,SNAPSHOT_PORTAL,CABECALHO_TASY,PROCEDIMENTOS_TASY,MATERIAIS_TASY)
     SELECT h.nr_sequencia_orcamento,:portal,:actor,:usuario,:estab,:perfil,:hash,:snapshot,
       JSON_OBJECT(h.* RETURNING CLOB),
       COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT(p.* RETURNING CLOB)
         ORDER BY p.nr_sequencia RETURNING CLOB)
         FROM TASY.orcamento_paciente_proc p WHERE p.nr_sequencia_orcamento=h.nr_sequencia_orcamento), TO_CLOB('[]')),
       COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT(m.* RETURNING CLOB)
         ORDER BY m.nr_sequencia RETURNING CLOB)
         FROM TASY.orcamento_paciente_mat m WHERE m.nr_sequencia_orcamento=h.nr_sequencia_orcamento), TO_CLOB('[]'))
     FROM TASY.orcamento_paciente h WHERE h.nr_sequencia_orcamento=:id`,
    {
      id,
      portal: snapshot.id,
      actor: snapshot.actorId,
      usuario: principal.tasyUsername,
      estab: principal.tasyEstablishment,
      perfil: principal.tasyProfile,
      hash,
      snapshot: { val: canonicalJson(snapshot), type: oracledb.CLOB },
    },
  );
  if (result.rowsAffected !== 1)
    throw new ApiError(
      503,
      "INITIAL_LOG_NOT_SAVED",
      "O registro inicial do orçamento não foi gravado. O envio foi desfeito.",
    );
}

async function recordExportHistory(c, { snapshot, principal, id, medicalFee }) {
  const note =
    `Portal ${snapshot.id}; usuario portal ${snapshot.actorId}; aguardando cotacao. ` +
    `Honorario medico no VL_MEDICO do procedimento principal=${medicalFee ?? "nao informado"}; valor hospitalar informado no portal (nao precificado no ERP)=${snapshot.data.valorHospitalar ?? "nao informado"}.`;
  await c.execute(
    `INSERT INTO TASY.orcamento_historico
    (nr_sequencia,nr_sequencia_orcamento,dt_atualizacao,nm_usuario,dt_atualizacao_nrec,nm_usuario_nrec,dt_historico,ds_historico,dt_liberacao)
    VALUES (TASY.ORCAMENTO_HISTORICO_SEQ.NEXTVAL,:id,SYSDATE,:usuario,SYSDATE,:usuario,SYSDATE,:nota,SYSDATE)`,
    { id, usuario: principal.tasyUsername, nota: note },
  );
}

// The Tasy calculation procedure commits independently. Keep the portal ID linked
// before calling it and make post-calculation audit writes recoverable on retry.
export function createBudgetExporter({ pool, enabled = false, audit = () => {} }) {
  return async (snapshot, principal) => {
    if (!enabled)
      throw new ApiError(
        403,
        "EXPORT_DISABLED",
        "Envio ao Tasy ainda não habilitado na homologação.",
      );
    if (
      !principal?.enabled ||
      !principal.operations.includes("orcamentos.enviar") ||
      !principal.tasyEstablishment ||
      !principal.tasyProfile
    )
      throw new ApiError(403, "FORBIDDEN", "Usuário sem permissão de envio ao Tasy.");
    const parsed = tasySelection.safeParse(snapshot.data.tasy);
    if (!parsed.success)
      throw new ApiError(
        400,
        "MISSING_TASY_SELECTION",
        "Crie um orçamento com paciente e itens selecionados no Tasy.",
      );
    const selection = parsed.data;
    const fee = snapshot.data.honorariosMedicos ?? null;
    if (
      fee !== null &&
      (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0 || fee > 9999999999.99)
    )
      throw new ApiError(
        400,
        "INVALID_MEDICAL_FEE",
        "Honorário médico inválido para envio ao Tasy.",
      );
    const medicalFee = fee === null ? null : Math.round(fee * 100) / 100;
    if (!selection.procedimentos.length && medicalFee !== null && medicalFee > 0)
      throw new ApiError(400, "MISSING_FEE_PROCEDURE", "O envio de honorários ao Tasy exige um procedimento. O orçamento somente OPME permanece salvo no portal.");
    if (!principal.allPessoaFisica && !principal.pessoaFisicaIds.includes(selection.cdPessoaFisica))
      throw new ApiError(403, "FORBIDDEN", "Paciente fora do escopo autorizado.");
    const hash = createHash("sha256").update(canonicalJson(snapshot)).digest("hex");
    let c,
      committing = false;
    try {
      c = await pool.getConnection();
      c.callTimeout = 15000;
      c.clientId = principal.tasyUsername;
      c.module = "portal-tasy-api";
      c.action = "orcamentos.enviar";
      await c.execute(
        `BEGIN
        TASY.wheb_usuario_pck.set_nm_usuario(:usuario);
        TASY.wheb_usuario_pck.set_cd_estabelecimento(:estab);
        TASY.wheb_usuario_pck.set_cd_perfil(:perfil);
        TASY.wheb_usuario_pck.set_ie_executar_trigger('S');
      END;`,
        {
          usuario: principal.tasyUsername,
          estab: principal.tasyEstablishment,
          perfil: principal.tasyProfile,
        },
      );
      const ctx = (
        await c.execute(`SELECT TASY.wheb_usuario_pck.get_nm_usuario AS "usuario",
        TASY.wheb_usuario_pck.get_cd_estabelecimento AS "estab",
        TASY.wheb_usuario_pck.get_cd_perfil AS "perfil",
        TASY.wheb_usuario_pck.get_ie_executar_trigger AS "triggers" FROM dual`)
      ).rows?.[0];
      if (
        ctx?.usuario !== principal.tasyUsername ||
        Number(ctx.estab) !== principal.tasyEstablishment ||
        Number(ctx.perfil) !== principal.tasyProfile ||
        ctx.triggers !== "S"
      )
        throw new ApiError(503, "TASY_CONTEXT_MISMATCH", "Contexto Tasy não confirmado.");
      // Concurrent inserts wait on the PK: the losing transaction reads the committed result.
      try {
        await c.execute(
          `INSERT INTO TASY.AEBMG_PORTAL_ORCAMENTO_ENVIO
          (ID_PORTAL,HASH_CONTEUDO,ID_USUARIO_PORTAL,NM_USUARIO)
          VALUES (:id,:hash,:actor,:usuario)`,
          { id: snapshot.id, hash, actor: snapshot.actorId, usuario: principal.tasyUsername },
        );
      } catch (error) {
        if (error.errorNum !== 1) throw error;
        const previous = (
          await c.execute(
            `SELECT HASH_CONTEUDO AS "hash", TO_CHAR(NR_ORCAMENTO) AS "id"
          FROM TASY.AEBMG_PORTAL_ORCAMENTO_ENVIO WHERE ID_PORTAL=:id`,
            { id: snapshot.id },
          )
        ).rows?.[0];
        if (previous?.hash !== hash || !previous.id)
          throw new ApiError(409, "EXPORT_CONFLICT", "Envio anterior requer conferência no Tasy.");
        const logged = await c.execute(
          `SELECT 1 AS "found" FROM TASY."AEBMG_PAINEL_ORÇAMENTO_LOG" WHERE NR_ORCAMENTO=:id`,
          { id: previous.id },
        );
        await c.rollback();
        if (!logged.rows?.length) {
          const primaryProcedure = selection.procedimentos[0];
          const primaryRow = primaryProcedure ? (
            await c.execute(
              `SELECT nr_sequencia AS "id" FROM TASY.orcamento_paciente_proc
               WHERE nr_sequencia_orcamento=:id AND cd_procedimento=:codigo
                 AND ie_origem_proced=:origem AND nr_seq_proc_princ IS NULL`,
              {
                id: previous.id,
                codigo: primaryProcedure.codigo,
                origem: primaryProcedure.origem,
              },
            )
          ).rows?.[0] : null;
          if (primaryProcedure && !primaryRow?.id)
            throw new ApiError(409, "EXPORT_CONFLICT", "Envio anterior requer conferência no Tasy.");
          committing = true;
          await calculateBudget(c, previous.id, principal, primaryRow?.id ?? null);
          await recordExportHistory(c, {
            snapshot,
            principal,
            id: previous.id,
            medicalFee,
          });
          await recordExportLog(c, { snapshot, principal, id: previous.id, hash });
          await c.commit();
        }
        return { nrOrcamento: previous.id, recuperado: true };
      }
      const patient = (
        await c.execute(
          `SELECT 1 AS "found" FROM TASY.pessoa_fisica
        WHERE cd_pessoa_fisica=:id AND nr_cpf=:cpf`,
          { id: selection.cdPessoaFisica, cpf: snapshot.data.paciente.cpf },
        )
      ).rows;
      if (patient?.length !== 1)
        throw new ApiError(409, "PATIENT_CHANGED", "Consulte novamente o paciente.");
      for (const item of selection.procedimentos) {
        const op = catalogoOperations["catalogos.procedimentos"];
        let matched = false;
        for (let offset = 0; offset <= 100000; offset += 100) {
          const page = await op.execute({
            connection: c,
            principal,
            input: {
              cdConvenio: selection.cdConvenio,
              cdCategoria: selection.cdCategoria,
              busca: item.codigo,
              offset,
            },
          });
          if (page.items.some((p) => p.codigo === item.codigo && p.origem === item.origem)) {
            matched = true;
            break;
          }
          if (!page.hasMore) break;
        }
        if (!matched)
          throw new ApiError(
            409,
            "CATALOG_CHANGED",
            "Procedimento sem vínculo ativo vigente. Revise o orçamento.",
          );
      }
      for (const item of selection.materiais) {
        let matched = false;
        for (const catalog of ["catalogos.opme", "catalogos.materiais"]) {
          for (let offset = 0; offset <= 100000; offset += 100) {
            const page = await catalogoOperations[catalog].execute({
              connection: c,
              input: { busca: item.codigo, offset },
            });
            if (page.items.some((m) => m.codigo === item.codigo)) {
              matched = true;
              break;
            }
            if (!page.hasMore) break;
          }
          if (matched) break;
        }
        if (!matched)
          throw new ApiError(
            409,
            "CATALOG_CHANGED",
            "Material OPME não está mais ativo no catálogo.",
          );
      }
      const next = async (name) =>
        (await c.execute(`SELECT TO_CHAR(TASY.${name}.NEXTVAL) AS "id" FROM dual`)).rows[0].id;
      const id = await next("ORCAMENTO_PACIENTE_SEQ");
      const isDoctorRequest =
        snapshot.data.origemSolicitacao === "medico" ||
        (snapshot.data.origemSolicitacao == null &&
          typeof snapshot.data.medico === "string" &&
          snapshot.data.medico !== "—");
      let cdMedico;
      if (isDoctorRequest) {
        const doctors = await c.execute(
          `SELECT cd_pessoa_fisica AS "cdMedico" FROM TASY.usuario
           WHERE LOWER(nm_usuario)=LOWER(:usuario) AND ie_situacao='A'`,
          { usuario: principal.tasyUsername },
          { maxRows: 2 },
        );
        if (doctors.rows?.length !== 1 || !doctors.rows[0].cdMedico)
          throw new ApiError(
            409,
            "DOCTOR_PERSON_NOT_FOUND",
            "O usuário Tasy do médico não possui CD_PESSOA_FISICA ativo para vincular ao orçamento.",
          );
        cdMedico = String(doctors.rows[0].cdMedico);
      }
      const budgetColumns = isDoctorRequest
        ? `nr_sequencia_orcamento,cd_estabelecimento,cd_pessoa_fisica,cd_medico,dt_orcamento,
           cd_convenio,cd_categoria,ie_status_orcamento,dt_atualizacao,nm_usuario,
           dt_atualizacao_nrec,nm_usuario_nrec,ds_observacao,
           cd_condicao_pagamento,ie_calculo_valor,vl_deposito`
        : `nr_sequencia_orcamento,cd_estabelecimento,cd_pessoa_fisica,dt_orcamento,
           cd_convenio,cd_categoria,ie_status_orcamento,dt_atualizacao,nm_usuario,
           dt_atualizacao_nrec,nm_usuario_nrec,ds_observacao,
           cd_condicao_pagamento,ie_calculo_valor,vl_deposito`;
      const budgetValues = isDoctorRequest
        ? `:id,:estab,:pessoa,:cdMedico,SYSDATE,:convenio,:categoria,6,SYSDATE,:usuario,SYSDATE,:usuario,:obs,
           :condicaoPagamento,:calculoValor,:deposito`
        : `:id,:estab,:pessoa,SYSDATE,:convenio,:categoria,6,SYSDATE,:usuario,SYSDATE,:usuario,:obs,
           :condicaoPagamento,:calculoValor,:deposito`;
      await c.execute(
        `INSERT INTO TASY.orcamento_paciente (${budgetColumns}) VALUES (${budgetValues})`,
        {
          id,
          estab: principal.tasyEstablishment,
          pessoa: selection.cdPessoaFisica,
          ...(isDoctorRequest ? { cdMedico } : {}),
          convenio: selection.cdConvenio,
          categoria: selection.cdCategoria,
          condicaoPagamento: 1,
          calculoValor: "B",
          deposito: 0,
          usuario: principal.tasyUsername,
          obs: `Portal ${snapshot.numero || snapshot.id}. Aguardando cotacao. Valores do portal nao constituem precificacao Tasy.`,
        },
      );
      let primary;
      for (const item of selection.procedimentos) {
        const itemId = await next("ORCAMENTO_PACIENTE_PROC_SEQ");
        await c.execute(
          `INSERT INTO TASY.orcamento_paciente_proc
          (nr_sequencia,nr_sequencia_orcamento,cd_procedimento,ie_origem_proced,qt_procedimento,
           dt_atualizacao,nm_usuario,nr_seq_proc_princ,vl_procedimento,vl_medico)
          VALUES (:itemId,:id,:codigo,:origem,:quantidade,SYSDATE,:usuario,:principal,:vlProcedimento,:vlMedico)`,
          {
            itemId,
            id,
            codigo: item.codigo,
            origem: item.origem,
            quantidade: item.quantidade,
            usuario: principal.tasyUsername,
            principal: primary ?? null,
            vlProcedimento: 0,
            // The amount entered in the portal belongs to the primary procedure
            // once; do not multiply by quantity or repeat it on additional items.
            vlMedico: primary === undefined ? medicalFee : null,
          },
        );
        primary ??= itemId;
      }
      for (const item of selection.materiais) {
        const itemId = await next("ORCAMENTO_PACIENTE_MAT_SEQ");
        await c.execute(
          `INSERT INTO TASY.orcamento_paciente_mat
          (nr_sequencia,nr_sequencia_orcamento,cd_material,qt_material,dt_atualizacao,nm_usuario,nr_seq_proc_princ)
          VALUES (:itemId,:id,:codigo,:quantidade,SYSDATE,:usuario,:principal)`,
          {
            itemId,
            id,
            codigo: item.codigo,
            quantidade: item.quantidade,
            usuario: principal.tasyUsername,
            principal: primary ?? null,
          },
        );
      }
      await c.execute(
        "UPDATE TASY.AEBMG_PORTAL_ORCAMENTO_ENVIO SET NR_ORCAMENTO=:orc WHERE ID_PORTAL=:id",
        { orc: id, id: snapshot.id },
      );
      committing = true;
      await calculateBudget(c, id, principal, primary);
      if (primary != null && medicalFee !== null) {
        const saved = await c.execute(
          `SELECT vl_medico AS "vlMedico" FROM TASY.orcamento_paciente_proc
           WHERE nr_sequencia=:itemId AND nr_sequencia_orcamento=:id`,
          { itemId: primary, id },
        );
        if (saved.rows?.length !== 1 || saved.rows[0].vlMedico !== medicalFee)
          throw new ApiError(
            409,
            "MEDICAL_FEE_NOT_SAVED",
            "O Tasy não confirmou o honorário no procedimento principal. O envio foi desfeito.",
          );
      }
      // Preserve the creation payload and the rows after native Tasy calculation.
      await recordExportHistory(c, { snapshot, principal, id, medicalFee });
      await recordExportLog(c, { snapshot, principal, id, hash });
      committing = true;
      await c.commit();
      return { nrOrcamento: id, recuperado: false };
    } catch (error) {
      if (c) await c.rollback().catch(() => {});
      audit({
        operation: "orcamentos.enviar",
        outcome: committing ? "unknown" : "failed",
        code: error.code,
        oracleError: error.errorNum,
      });
      if (error instanceof ApiError && !committing) throw error;
      throw new ApiError(
        503,
        committing ? "WRITE_OUTCOME_UNKNOWN" : "TASY_EXPORT_FAILED",
        committing
          ? "Sem confirmação do envio. Reconcilie a mesma solicitação antes de qualquer novo envio."
          : "Não foi possível enviar ao Tasy. Confira a configuração e os registros da integração.",
      );
    } finally {
      if (c) await c.close({ drop: true }).catch(() => {});
    }
  };
}
