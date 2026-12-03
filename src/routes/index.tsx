import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  FileText,
  Plus,
  Search,
  Stethoscope,
  Timer,
} from "lucide-react";
import { AppShell } from "@/components/portal/app-shell";
import { PageHeader } from "@/components/portal/page-header";
import { MetricCard } from "@/components/portal/metric-card";
import { NewRequestDialog } from "@/components/portal/new-request-dialog";
import { RequestTable } from "@/components/portal/request-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useRequests } from "@/lib/data/hooks";
import { useSession } from "@/lib/auth/session";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Portal de Orçamentos de Consultas" },
      {
        name: "description",
        content:
          "Painel interno com indicadores de solicitações, honorários médicos e valores hospitalares.",
      },
      { property: "og:title", content: "Dashboard — Portal de Orçamentos de Consultas" },
      {
        property: "og:description",
        content: "Acompanhe solicitações, honorários e orçamentos em um único portal hospitalar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

const legacyFlow = [
  { label: "Solicitação", icon: ClipboardList, desc: "Registro inicial" },
  { label: "Médico", icon: Stethoscope, desc: "Solicitação do orçamento" },
  { label: "Comercial", icon: Briefcase, desc: "Valores hospitalares" },
  { label: "Orçamento", icon: FileText, desc: "Valor total ao paciente" },
];

function Dashboard() {
  const { user } = useSession();
  const { data: requests = [] } = useRequests();
  const managed = requests.some((r) => r.tasyGerenciado);
  const flow = managed
    ? [
        { label: "Médico", icon: Stethoscope, desc: "Cria o orçamento no portal" },
        { label: "Custos", icon: Search, desc: "Revisa valores no Tasy" },
        { label: "Paciente", icon: FileText, desc: "Recebe o PDF e paga" },
        { label: "Tesouraria", icon: CheckCircle2, desc: "Registra o pagamento no Tasy" },
      ]
    : legacyFlow;
  const metrics = {
    pendentes: requests.filter((r) => ["pendente", "aguardando_documentacao"].includes(r.status))
      .length,
    emAnalise: requests.filter((r) => ["em_analise", "aguardando_cotacao"].includes(r.status))
      .length,
    aguardandoMedico: requests.filter((r) =>
      ["aguardando_medico", "em_aprovacao"].includes(r.status),
    ).length,
    aguardandoComercial: requests.filter((r) =>
      ["aguardando_comercial", "aguardando_pagamento"].includes(r.status),
    ).length,
    concluidos: requests.filter((r) => r.status === "concluido").length,
  };

  return (
    <AppShell>
      <PageHeader
        title="Dashboard"
        description="Visão geral dos orçamentos de consultas particulares."
        actions={
          <div className="flex items-center gap-2">
            {user?.perfil !== "Gerais" && (
              <NewRequestDialog
                trigger={
                  <Button variant="outline">
                    <Plus className="h-4 w-4" /> Novo orçamento
                  </Button>
                }
              />
            )}
            <Button asChild>
              <Link to="/orcamentos">
                Ver orçamentos <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          label="Pendentes"
          value={metrics.pendentes}
          icon={ClipboardList}
          hint="Aguardando triagem"
        />
        <MetricCard
          label={managed ? "Aguardando cotação" : "Em análise"}
          value={metrics.emAnalise}
          icon={Search}
          hint="Sob avaliação de Custos"
        />
        <MetricCard
          label={managed ? "Em aprovação" : "Aguardando médico"}
          value={metrics.aguardandoMedico}
          icon={Stethoscope}
          tone="warning"
          hint={managed ? "PDF disponível ao médico" : "Acompanhamento da solicitação"}
        />
        <MetricCard
          label={managed ? "Comprovante pendente" : "Aguardando Comercial"}
          value={metrics.aguardandoComercial}
          icon={Briefcase}
          hint={managed ? "Aguardando Tesouraria" : "Valores hospitalares"}
        />
        <MetricCard
          label="Orçamentos concluídos"
          value={metrics.concluidos}
          icon={CheckCircle2}
          tone="success"
          hint={managed ? "Pagamento registrado" : "Prontos para envio"}
        />
      </div>

      <Card className="shadow-card">
        <CardHeader className="gap-1">
          <CardTitle className="text-base">Fluxo atual das solicitações</CardTitle>
          <p className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
            <Timer className="h-3.5 w-3.5" />{" "}
            {managed ? "Acompanhamento do Tasy" : "Representação inicial — sujeita a ajustes"}
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-4">
            {flow.map((step, i) => (
              <div key={step.label} className="relative">
                <div className="h-full rounded-xl border border-border bg-muted/30 p-4">
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-accent-foreground">
                      <step.icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{step.label}</p>
                      <p className="truncate text-xs text-muted-foreground">{step.desc}</p>
                    </div>
                  </div>
                </div>
                {i < flow.length - 1 ? (
                  <ArrowRight className="absolute -right-3 top-1/2 hidden h-5 w-5 -translate-y-1/2 text-muted-foreground md:block" />
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 className="truncate text-lg font-semibold text-foreground">Orçamentos recentes</h2>
          <Button asChild variant="ghost" size="sm">
            <Link to="/orcamentos">Ver todas</Link>
          </Button>
        </div>
        <RequestTable requests={requests.slice(0, 6)} />
      </section>
    </AppShell>
  );
}
