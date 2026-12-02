import test from "node:test";
import assert from "node:assert/strict";
import { pessoaFisicaOperations } from "../src/pessoa-fisica.mjs";

const operation = pessoaFisicaOperations({ directDmlEnabled: false })["pessoas-fisicas.buscar-cpf"];
const principal = { pessoaFisicaIds: ["123"] };
const input = { nrCpf: "52998224725" };
const person = { cdPessoaFisica: "123", nmPessoaFisica: "Paciente de teste", nrCpf: input.nrCpf };
const connection = (rows) => ({
  execute: async (sql, binds, options) => {
    assert.match(sql, /nr_cpf = :nrCpf AND ROWNUM <= 2/);
    assert.deepEqual(binds, input);
    assert.equal(options.maxRows, 2);
    return { rows };
  },
});

test("CPF search validates input, uses binds and requires record scope", async () => {
  assert.equal(operation.schema.safeParse({ nrCpf: "' OR 1=1" }).success, false);
  assert.equal(Boolean(await operation.authorize({ principal: {} })), false);
  assert.equal(await operation.authorize({ principal }), true);
  assert.deepEqual(
    await operation.execute({ connection: connection([person]), input, principal }),
    person,
  );
});

test("CPF search never returns inaccessible records and rejects duplicates", async () => {
  for (const rows of [[], [{ ...person, cdPessoaFisica: "999" }]]) {
    await assert.rejects(
      operation.execute({ connection: connection(rows), input, principal }),
      (error) => error.code === "NOT_FOUND",
    );
  }
  await assert.rejects(
    operation.execute({ connection: connection([person, person]), input, principal }),
    (error) => error.code === "AMBIGUOUS_RECORD",
  );
});

test("name search requires both name and valid birth date and uses bound criteria", async () => {
  assert.equal(operation.schema.safeParse({ nmPessoaFisica: "Maria" }).success, false);
  assert.equal(
    operation.schema.safeParse({ nmPessoaFisica: "Maria", dtNascimento: "1990-02-30" }).success,
    false,
  );
  const input = operation.schema.parse({ nmPessoaFisica: "Maria", dtNascimento: "1990-02-10" });
  const result = await operation.execute({
    input,
    principal,
    connection: {
      execute: async (sql, binds, options) => {
        assert.match(sql, /UPPER\(nm_pessoa_fisica\) LIKE UPPER\(:nmPessoaFisica\)/);
        assert.match(sql, /dt_nascimento >= TO_DATE\(:dtNascimento/);
        assert.match(sql, /cd_pessoa_fisica IN \(:scope0\)/);
        assert.equal(binds.nmPessoaFisica, "%Maria%");
        assert.equal(binds.dtNascimento, "1990-02-10");
        assert.equal(binds.scope0, "123");
        assert.equal(options.maxRows, 21);
        return { rows: [person] };
      },
    },
  });
  assert.deepEqual(result, [person]);
});

test("medical-record search binds the medical-record number, not the person code or CPF", async () => {
  const input = operation.schema.parse({ nrProntuario: "45678" });
  assert.equal(operation.schema.safeParse({ nrProntuario: "abc" }).success, false);
  const result = await operation.execute({
    input,
    principal,
    connection: {
      execute: async (sql, binds) => {
        assert.match(sql, /nr_prontuario = :nrProntuario/);
        assert.equal(binds.nrProntuario, "45678");
        return { rows: [person] };
      },
    },
  });
  assert.deepEqual(result, [person]);
});

test("new search modes deny out-of-scope patients and empty scopes", async () => {
  for (const input of [
    { nrProntuario: "45678" },
    { nmPessoaFisica: "Maria", dtNascimento: "1990-02-10" },
  ]) {
    await assert.rejects(
      operation.execute({
        input,
        principal,
        connection: {
          execute: async () => ({ rows: [{ ...person, cdPessoaFisica: "999" }] }),
        },
      }),
      (error) => error.code === "NOT_FOUND",
    );
    await assert.rejects(
      operation.execute({
        input,
        principal: {},
        connection: {
          execute: async () => {
            throw new Error("Should not query");
          },
        },
      }),
      (error) => error.code === "NOT_FOUND",
    );
  }
});
