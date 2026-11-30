import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase, migrate } from "../src/portal/database.mjs";
import { createPortalOperations } from "../src/portal/operations.mjs";
import { createUser } from "../src/portal/auth.mjs";
import { secretaryOperations } from "../src/portal/request-scope.mjs";

const senha = "Only-for-this-test-2026!";
const fees = {
  honorariosMedicos: 0,
  diaria: null,
  cti: null,
  fisioterapia: null,
  tempoBloco: "120",
  opme: "",
  anatomoPatologico: "",
  reservaSangue: "",
  equipeMultidisciplinar: "",
  obsMedico: "",
};
const patient = {
  nome: "Pessoa fictícia de teste",
  cpf: "529.982.247-25",
  nascimento: "1990-01-20",
  telefone: "",
};

test("Secretária: médicos atribuídos pelo administrador limitam o que ela cria e vê", async (t) => {
  const db = await openDatabase({ PORTAL_DB_MODE: "pglite", PORTAL_DATA_DIR: ":memory:" });
  t.after(() => db.close());
  await migrate(db);
  const make = (nome, perfil) =>
    createUser(db, { nome, email: `${nome.toLowerCase()}@example.test`, perfil, senha });
  const admin = await make("Admin", "Administrador");
  const assigned = await make("Atribuido", "Médico");
  const outsider = await make("Outro", "Médico");
  const commercial = await make("Comercial", "Comercial");
  const run = createPortalOperations(db, { validateTasyLink: async (v) => v });
  const link = { nmUsuario: "secretaria", cdPerfil: 10, cdEstabelecimento: 2 };
  const account = {
    nome: "Secretaria",
    email: "secretaria@example.test",
    perfil: "Secretária",
    senha,
  };
  const code = (wanted) => (e) => e.code === wanted;

  await t.test("o cadastro exige ao menos um médico válido e só o administrador atribui", async () => {
    await assert.rejects(run("createUser", { ...account, ...link }, admin), code("INVALID_INPUT"));
    await assert.rejects(
      run("createUser", { ...account, ...link, medicoIds: [commercial.id] }, admin),
      code("INVALID_INPUT"),
    );
    await assert.rejects(
      run("createUser", { ...account, ...link, medicoIds: [assigned.id] }, commercial),
      code("FORBIDDEN"),
    );
    assert.equal(
      (await db.query("SELECT count(*)::int n FROM portal.users WHERE perfil='Secretária'")).rows[0]
        .n,
      0,
    );
    await run("createUser", { ...account, ...link, medicoIds: [assigned.id] }, admin);
    const listed = (await run("listUsers", {}, admin)).find((u) => u.email === account.email);
    assert.deepEqual(listed.medicoIds, [assigned.id]);
  });

  const secretary = (
    await db.query("SELECT id,nome,perfil FROM portal.users WHERE perfil='Secretária'")
  ).rows[0];

  await t.test("ela escolhe apenas entre os médicos atribuídos", async () => {
    assert.deepEqual(
      (await run("listDoctors", {}, secretary)).map((d) => d.id),
      [assigned.id],
    );
    assert.equal((await run("listDoctors", {}, commercial)).length, 2);
  });

  let id;
  await t.test("ela cria orçamento só para médico atribuído, em nome dele", async () => {
    const base = { ...patient, origem: "medico", medico: fees };
    await assert.rejects(run("createRequest", base, secretary), code("INVALID_INPUT"));
    await assert.rejects(
      run("createRequest", { ...base, medicoUserId: outsider.id }, secretary),
      code("FORBIDDEN"),
    );
    await assert.rejects(
      run("createRequest", { ...patient, medicoUserId: assigned.id }, secretary),
      code("FORBIDDEN"),
    );
    id = await run("createRequest", { ...base, medicoUserId: assigned.id }, secretary);
    const row = (
      await db.query("SELECT created_by,assigned_to,data FROM portal.requests WHERE id=$1", [id])
    ).rows[0];
    assert.equal(row.created_by, secretary.id);
    assert.equal(row.assigned_to, assigned.id);
    assert.equal(row.data.medico, "Atribuido");
    assert.equal(row.data.solicitante, "Secretaria");
  });

  await t.test("o médico atribuído vê o orçamento; ela não vê os de outros médicos", async () => {
    assert.equal((await run("getRequest", { id }, assigned)).id, id);
    const foreign = await run(
      "createRequest",
      { ...patient, origem: "medico", medico: fees },
      outsider,
    );
    assert.deepEqual(
      (await run("listRequests", {}, secretary)).map((r) => r.id),
      [id],
    );
    await assert.rejects(run("getRequest", { id: foreign }, secretary), code("NOT_FOUND"));
    await assert.rejects(run("getTimeline", { id: foreign }, secretary), code("NOT_FOUND"));
    assert.equal((await run("listRequests", {}, commercial)).length, 2);
  });

  await t.test("ela não altera honorários, usuários nem inativa orçamentos", async () => {
    await assert.rejects(run("saveDoctorFees", { id, input: fees }, secretary), code("FORBIDDEN"));
    await assert.rejects(run("listUsers", {}, secretary), code("FORBIDDEN"));
    for (const op of ["deactivateRequest", "editRequest", "saveDoctorFees", "updateUser"])
      assert.equal(secretaryOperations.has(op), false);
  });

  await t.test("Comercial escolhe o médico solicitante na criação", async () => {
    const created = await run(
      "createRequest",
      { ...patient, medicoUserId: assigned.id },
      commercial,
    );
    assert.equal((await run("getRequest", { id: created }, assigned)).medico, "Atribuido");
    await assert.rejects(
      run("createRequest", { ...patient, medicoUserId: commercial.id }, commercial),
      code("INVALID_INPUT"),
    );
  });

  await t.test("trocar os médicos ou o perfil retira o acesso na hora", async () => {
    const edit = { id: secretary.id, nome: "Secretaria", email: account.email };
    await run("updateUser", { ...edit, perfil: "Secretária", medicoIds: [outsider.id] }, admin);
    await assert.rejects(run("getRequest", { id }, secretary), code("NOT_FOUND"));
    assert.deepEqual(
      (await run("listDoctors", {}, secretary)).map((d) => d.id),
      [outsider.id],
    );
    await assert.rejects(
      run("updateUser", { ...edit, perfil: "Secretária", medicoIds: [] }, admin),
      code("INVALID_INPUT"),
    );
    await run("updateUser", { ...edit, perfil: "Comercial" }, admin);
    assert.equal(
      (await db.query("SELECT count(*)::int n FROM portal.secretary_doctors")).rows[0].n,
      0,
    );
  });
});
