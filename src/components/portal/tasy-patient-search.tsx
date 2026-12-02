import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getTasyClient } from "@/lib/data/tasy-supabase";
import { isValidCpf, TasyApiError, type PessoaFisicaTasy } from "@/lib/data/tasy";

export function TasyPatientSearch({
  onSelect,
  onNotFound,
  surgicalSearch = false,
}: {
  onSelect: (person: PessoaFisicaTasy) => void;
  onNotFound?: (cpf: string) => void;
  surgicalSearch?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("cpf");
  const [birthDate, setBirthDate] = useState("");
  const [results, setResults] = useState<PessoaFisicaTasy[]>([]);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  useEffect(
    () => () => {
      revision.current++;
    },
    [],
  );

  async function search() {
    const value = mode === "nome" ? query.trim() : query.trim().replace(/[.\-\s]/g, "");
    if (
      mode === "nome"
        ? value.length < 3 || !birthDate
        : mode === "prontuario"
          ? !/^\d{1,15}$/.test(value)
          : !isValidCpf(value)
    ) {
      toast.error(
        mode === "nome"
          ? "Informe o nome (pelo menos 3 caracteres) e a data de nascimento."
          : mode === "prontuario"
            ? "Informe um prontuário válido, somente com números."
            : "Informe um CPF válido com 11 dígitos.",
      );
      return;
    }
    const current = ++revision.current;
    setBusy(true);
    setResults([]);
    try {
      const client = getTasyClient();
      const people =
        mode === "nome"
          ? await client.buscarPessoaFisicaPorNomeNascimento(value, birthDate)
          : mode === "prontuario"
            ? await client.buscarPessoaFisicaPorProntuario(value)
            : [await client.buscarPessoaFisicaPorCpf(value)];
      if (current !== revision.current) return;
      if (people.length === 1 && people[0]) selectPerson(people[0]);
      else setResults(people);
    } catch (error) {
      if (
        current === revision.current &&
        mode === "cpf" &&
        error instanceof TasyApiError &&
        error.code === "NOT_FOUND"
      ) {
        onNotFound?.(value);
        toast.info("CPF não encontrado. Preencha os campos para cadastrar a pessoa no Tasy.");
      } else if (current === revision.current)
        toast.error(
          error instanceof Error ? error.message : "Não foi possível consultar o paciente.",
        );
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }

  function selectPerson(person: PessoaFisicaTasy) {
    onSelect(person);
    setResults([]);
    toast.success("Dados do paciente preenchidos a partir do Tasy. Confira antes de salvar.");
  }

  return (
    <div className="grid gap-2 rounded-md border p-3">
      <Label htmlFor="tasy-patient-query">Buscar o paciente</Label>
      <div className="flex flex-wrap gap-2">
        <Select
          disabled={busy}
          value={mode}
          onValueChange={(value) => {
            setMode(value);
            setQuery("");
            setBirthDate("");
            setResults([]);
          }}
        >
          <SelectTrigger aria-label="Buscar por" className="w-full sm:w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cpf">CPF</SelectItem>
            {surgicalSearch && <SelectItem value="nome">Nome + data de nascimento</SelectItem>}
            {surgicalSearch && <SelectItem value="prontuario">Prontuário</SelectItem>}
          </SelectContent>
        </Select>
        <Input
          id="tasy-patient-query"
          className="min-w-40 flex-1"
          inputMode={mode === "nome" ? "text" : "numeric"}
          placeholder={
            mode === "nome"
              ? "Nome do paciente"
              : mode === "prontuario"
                ? "Número do prontuário"
                : "CPF"
          }
          value={query}
          disabled={busy}
          onChange={(event) => {
            setQuery(event.target.value);
            setResults([]);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (!busy) void search();
            }
          }}
        />
        {mode === "nome" && (
          <Input
            type="date"
            aria-label="Data de nascimento para busca"
            className="w-full sm:w-44"
            value={birthDate}
            disabled={busy}
            onChange={(event) => {
              setBirthDate(event.target.value);
              setResults([]);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (!busy) void search();
              }
            }}
          />
        )}
        <Button type="button" disabled={busy} onClick={() => void search()}>
          {busy ? "Consultando…" : "Buscar"}
        </Button>
      </div>
      {results.length > 1 && (
        <div className="max-h-60 overflow-y-auto divide-y" aria-label="Pacientes encontrados">
          {results.map((person) => (
            <div
              key={person.cdPessoaFisica}
              className="flex items-center justify-between gap-3 py-2"
            >
              <div className="min-w-0 text-sm">
                <div className="font-medium break-words">{person.nmPessoaFisica}</div>
                <div className="text-muted-foreground">
                  {person.dtNascimento?.split("-").reverse().join("/")} · CPF: {person.nrCpf ?? "—"}{" "}
                  · Código: {person.cdPessoaFisica}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => selectPerson(person)}
              >
                Selecionar
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
