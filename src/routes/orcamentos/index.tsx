import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  CheckCircle2,
  FileSearch,
  FileText,
  History,
  Plus,
  Stethoscope,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/portal/app-shell";
import { PageHeader } from "@/components/portal/page-header";
import { RequestTable } from "@/components/portal/request-table";
import { EmptyState } from "@/components/portal/empty-state";
import { MetricCard } from "@/components/portal/metric-card";
import { SearchAndFilters, type Filters } from "@/components/portal/search-and-filters";
import { NewRequestDialog } from "@/components/portal/new-request-dialog";
import { Button } from "@/components/ui/button";
import { formatCurrency, totalOf } from "@/data/mock";
import { useRequests } from "@/lib/data/hooks";
import { useSession } from "@/lib/auth/session";

export const Route = createFileRoute("/orcamentos/")({
  head: () => ({
    meta: [
      { title: "Orçamentos — Portal de Orçamentos" },
      {
        name: "description",
        content:
          "Todos os orçamentos de consultas particulares, com filtros por status, médico, procedimento e período.",
      },
      { property: "og:title", content: "Orçamentos — Portal de Orçamentos" },
      {
        property: "og:description",
        content: "Acompanhe orçamentos em andamento e finalizados em uma única lista.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: OrcamentosPage,
});

function OrcamentosPage() {
  const { data: requests = [] } = useRequests();
  const { user } = useSession();
  const isSecretaria = user?.perfil === "Secretária";
  const isMedico = user?.perfil === "Médico" || isSecretaria;
  const isGerais = user?.perfil === "Gerais";
  const [filters, setFilters] = useState<Filters>({
    busca: "",
    status: "todos",
    medico: "todos",
    especialidade: "todas",
    periodo: "30",
  });

  const concluidos = requests.filter((r) => r.status === "concluido");
  const soma = concluidos.reduce((acc, r) => acc + (totalOf(r) ?? 0), 0);
  const media = concluidos.length ? soma / concluidos.length : 0;
  const emCotacao = requests.filter((r) =>
    ["pendente", "em_analise", "aguardando_cotacao"].includes(r.status),
  );
  const emAprovacao = requests.filter((r) => r.status === "em_aprovacao");

  const filtered = useMemo(
    () =>
      requests.filter((r) => {
        const q = filters.busca.trim().toLowerCase();
        if (
          q &&
          !r.paciente.nome.toLowerCase().includes(q) &&
          !(r.numero ?? "").toLowerCase().includes(q)
        )
          return false;
        if (filters.status !== "todos" && r.status !== filters.status) return false;
        if (filters.medico !== "todos" && r.medico !== filters.medico) return false;
        if (filters.especialidade !== "todas" && r.especialidade !== filters.especialidade)
          return false;
        return true;
      }),
    [filters, requests],
  );

  return (
    <AppShell>
      <PageHeader
        title={
          isSecretaria
            ? "Orçamentos dos meus médicos"
            : isMedico || isGerais
              ? "Meus orçamentos"
              : "Orçamentos"
        }
        description={
          user?.needsPortalApproval
            ? "Visualização de orçamentos no primeiro acesso."
            : isSecretaria
              ? "Crie orçamentos em nome dos médicos atribuídos a você e acompanhe o andamento."
              : isMedico
                ? "Crie orçamentos e acompanhe a cotação, a aprovação e seu histórico."
                : isGerais
                  ? "Visualize apenas os orçamentos que você criou."
                  : "Todos os orçamentos registrados no portal, do pedido inicial ao valor consolidado."
        }
        actions={
          user?.needsPortalApproval || user?.perfil === "Gerais" ? undefined : (
            <NewRequestDialog
              origem={isMedico ? "medico" : "comercial"}
              trigger={
                <Button className="w-full sm:w-auto">
                  <Plus className="h-4 w-4" /> Novo orçamento
                </Button>
              }
            />
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        {isMedico ? (
          <>
            <MetricCard
              label="Em cotação"
              value={emCotacao.length}
              icon={Stethoscope}
              tone="warning"
              hint="Aguardando revisão dos valores hospitalares"
            />
            <MetricCard
              label="Em aprovação"
              value={emAprovacao.length}
              icon={CheckCircle2}
              tone="success"
            />
            <MetricCard label="Total no histórico" value={requests.length} icon={History} />
          </>
        ) : (
          <>
            <MetricCard
              label="Concluídos"
              value={concluidos.length}
              icon={CheckCircle2}
              tone="success"
            />
            <MetricCard label="Valor consolidado" value={formatCurrency(soma)} icon={Wallet} />
            <MetricCard label="Ticket médio" value={formatCurrency(media)} icon={FileText} />
          </>
        )}
      </div>

      <SearchAndFilters filters={filters} onChange={setFilters} />

      {filtered.length === 0 ? (
        <EmptyState
          icon={FileSearch}
          title="Nenhum orçamento encontrado"
          description="Ajuste os filtros ou o termo de busca para visualizar outros resultados."
        />
      ) : (
        <RequestTable
          requests={filtered}
          manage={!isMedico && !isGerais && !user?.needsPortalApproval}
        />
      )}
    </AppShell>
  );
}
