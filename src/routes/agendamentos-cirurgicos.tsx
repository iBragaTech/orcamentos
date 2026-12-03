import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { CalendarDays, FileText, Plus, Search, XCircle } from "lucide-react";
import { AppShell } from "@/components/portal/app-shell";
import { EmptyState } from "@/components/portal/empty-state";
import { NewSurgicalAppointmentDialog } from "@/components/portal/new-surgical-appointment-dialog";
import { PageHeader } from "@/components/portal/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useSession } from "@/lib/auth/session";
import { openSurgicalRequestDocument } from "@/lib/surgical-request-document";
import { useCancelSurgicalAppointment, useSurgicalAppointments } from "@/lib/data/hooks";
import {
  surgicalAppointmentStatusLabels,
  type SurgicalAppointmentStatus,
} from "@/data/surgical-appointments";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/agendamentos-cirurgicos")({
  head: () => ({
    meta: [
      { title: "Solicitações Cirúrgicas — Portal de Orçamentos" },
      {
        name: "description",
        content: "Solicitação e acompanhamento de datas para agendamentos cirúrgicos.",
      },
      { property: "og:title", content: "Solicitações Cirúrgicas — Portal de Orçamentos" },
      {
        property: "og:description",
        content: "Acompanhe solicitações de agendamento cirúrgico por médico e paciente.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SurgicalAppointmentsPage,
});

function dateBr(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(
    new Date(`${value.slice(0, 10)}T00:00:00Z`),
  );
}

function createdDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

function cpfBr(value: string) {
  return value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
}

function Status({ status }: { status: SurgicalAppointmentStatus }) {
  return (
    <Badge
      variant="outline"
      className={
        status === "confirmado"
          ? "border-success/30 bg-success-soft text-success"
          : status === "cancelado"
            ? "border-destructive/30 bg-destructive/10 text-destructive"
            : "border-warning/30 bg-warning-soft text-warning-foreground"
      }
    >
      {surgicalAppointmentStatusLabels[status]}
    </Badge>
  );
}

function SurgicalPdfButton({
  appointment,
}: {
  appointment: import("@/data/surgical-appointments").SurgicalAppointment;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        if (!openSurgicalRequestDocument(appointment))
          toast.error("Permita pop-ups para abrir o documento.");
      }}
    >
      <FileText className="h-4 w-4" /> Gerar PDF
    </Button>
  );
}

function CancelSurgicalAppointmentButton({ appointmentId }: { appointmentId: string }) {
  const [open, setOpen] = useState(false);
  const cancel = useCancelSurgicalAppointment();

  async function confirmCancel() {
    try {
      await cancel.mutateAsync(appointmentId);
      toast.success("Solicitação cirúrgica cancelada.");
      setOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível cancelar a solicitação.",
      );
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <XCircle className="h-4 w-4 text-destructive" />
        <span>Cancelar</span>
      </Button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancelar solicitação cirúrgica?</AlertDialogTitle>
          <AlertDialogDescription>
            A solicitação será marcada como cancelada. Essa ação não poderá ser desfeita.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={cancel.isPending}>Voltar</AlertDialogCancel>
          <Button variant="destructive" onClick={confirmCancel} disabled={cancel.isPending}>
            {cancel.isPending ? "Cancelando..." : "Confirmar cancelamento"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ViewSurgicalAppointmentButton({
  appointment,
}: {
  appointment: import("@/data/surgical-appointments").SurgicalAppointment;
}) {
  const data = appointment.dados;
  const display = (value?: string | number | null) =>
    value == null || String(value).trim() === "" ? "—" : String(value);
  const procedures = (items: { nome: string; quantidade: number }[] | undefined) =>
    items?.length ? items.map((item) => `${item.nome} × ${item.quantidade}`).join("\n") : "—";
  const fields: [string, string][] = [
    ["Número no portal", display(data?.numeroSolicitacaoPortal)],
    ["Sequência da fila Tasy", display(data?.nrSequenciaFilaTasy)],
    [
      "Situação no Tasy",
      data?.statusFilaTasy === "registrada"
        ? "Registrada"
        : data?.statusFilaTasy === "falhou"
          ? "Falhou"
          : data?.statusFilaTasy === "verificar"
            ? "Confirme no Tasy antes de reenviar"
            : "Pendente de confirmação",
    ],
    ["Paciente", appointment.patientName],
    ["CPF", cpfBr(appointment.patientCpf)],
    ["Médico solicitante", appointment.doctorName],
    [
      "Data prevista",
      `${dateBr(appointment.desiredDate)} ${data?.dataCirurgia?.slice(11, 16) ?? ""}`.trim(),
    ],
    ["Convênio", display(data?.convenio)],
    ["Procedimento principal", procedures(data?.procedimentoPrincipal)],
    ["Procedimentos adicionais", procedures(data?.procedimentosAdicionais)],
    ["Observações", display(data?.observacoes)],
    ["Diagnóstico", display(data?.diagnostico)],
    ["Alergias", display(data?.alergias)],
    ["CID", display(data?.cid)],
    ["Lateralidade", display(data?.lateralidade)],
    ["Regime de internação", display(data?.regimeInternacao)],
    ["Duração prevista", data?.duracaoPrevistaMin ? `${data.duracaoPrevistaMin} min` : "—"],
    ["Porte", display(data?.porte)],
    ["Anestesia", display(data?.anestesia)],
    ["Equipamentos", display(data?.equipamentos?.join(", "))],
    [
      "OPME",
      display(data?.opme?.map((item) => `${item.material} × ${item.quantidade ?? 1}`).join("\n")),
    ],
    [
      "Fios cirúrgicos",
      display(
        data?.fiosCirurgicos
          ?.map((item) => `${item.material} × ${item.quantidade ?? 1}`)
          .join("\n"),
      ),
    ],
  ];
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Visualizar
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Solicitação {display(data?.numeroSolicitacaoPortal)}</DialogTitle>
        </DialogHeader>
        <dl className="grid gap-4 sm:grid-cols-2">
          {fields.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

function SurgicalAppointmentsPage() {
  const { user } = useSession();
  const { data: appointments = [], isLoading, error } = useSurgicalAppointments();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("todos");
  const canCreate =
    user?.perfil === "Médico" || user?.perfil === "Gerais" || user?.perfil === "Secretária";
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("pt-BR");
    const digits = query.replace(/\D/g, "");
    return appointments.filter(
      (appointment) =>
        (status === "todos" || appointment.status === status) &&
        (!term ||
          appointment.patientName.toLocaleLowerCase("pt-BR").includes(term) ||
          (digits.length > 0 && appointment.patientCpf.includes(digits))),
    );
  }, [appointments, query, status]);

  return (
    <AppShell>
      <PageHeader
        title="Solicitações Cirúrgicas"
        description={
          canCreate
            ? "Crie solicitações e acompanhe todas as solicitações cirúrgicas."
            : user?.needsPortalApproval
              ? "Visualização das solicitações cirúrgicas no primeiro acesso."
              : "Acompanhe as solicitações de agendamento enviadas pelos médicos."
        }
        actions={
          canCreate ? (
            <NewSurgicalAppointmentDialog
              trigger={
                <Button className="w-full sm:w-auto">
                  <Plus className="h-4 w-4" /> Nova solicitação
                </Button>
              }
            />
          ) : null
        }
      />

      <div className="grid gap-3 rounded-lg border border-border bg-card p-4 shadow-card sm:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Buscar agendamento"
            placeholder="Buscar por paciente ou CPF..."
            value={query}
            className="pl-9"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger aria-label="Filtrar situação" className="w-full">
            <SelectValue placeholder="Situação" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todas as situações</SelectItem>
            <SelectItem value="solicitado">Solicitado</SelectItem>
            <SelectItem value="confirmado">Confirmado</SelectItem>
            <SelectItem value="cancelado">Cancelado</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando agendamentos…</p>
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">
          {error instanceof Error ? error.message : "Não foi possível carregar os agendamentos."}
        </p>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={
            appointments.length ? "Nenhum agendamento encontrado" : "Nenhum agendamento solicitado"
          }
          description={
            appointments.length
              ? "Ajuste a busca ou a situação para visualizar outros resultados."
              : canCreate
                ? "Use Novo agendamento para solicitar uma data de cirurgia."
                : "As solicitações enviadas pelos médicos aparecerão aqui."
          }
        />
      ) : (
        <>
          <div className="grid gap-3 md:hidden">
            {filtered.map((appointment) => (
              <article
                key={appointment.id}
                className="rounded-lg border border-border bg-card p-4 shadow-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold">{appointment.patientName}</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {cpfBr(appointment.patientCpf)}
                    </p>
                  </div>
                  <Status status={appointment.status} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Data desejada</dt>
                    <dd className="mt-1 font-medium">{dateBr(appointment.desiredDate)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Médico</dt>
                    <dd className="mt-1 font-medium">{appointment.doctorName}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                  <ViewSurgicalAppointmentButton appointment={appointment} />
                  <SurgicalPdfButton appointment={appointment} />
                  {appointment.doctorUserId === user?.id && appointment.status !== "cancelado" && (
                    <CancelSurgicalAppointmentButton appointmentId={appointment.id} />
                  )}
                </div>
              </article>
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-lg border border-border bg-card shadow-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead>Paciente</TableHead>
                  <TableHead>CPF</TableHead>
                  <TableHead>Médico solicitante</TableHead>
                  <TableHead>Data desejada</TableHead>
                  <TableHead>Nº portal / fila Tasy</TableHead>
                  <TableHead>Solicitado em</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((appointment) => (
                  <TableRow key={appointment.id}>
                    <TableCell className="font-medium">{appointment.patientName}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {cpfBr(appointment.patientCpf)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {appointment.doctorName}
                    </TableCell>
                    <TableCell className="font-medium">{dateBr(appointment.desiredDate)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {appointment.dados?.numeroSolicitacaoPortal ?? "—"}
                      <span className="block text-xs">
                        Fila Tasy:{" "}
                        {appointment.dados?.nrSequenciaFilaTasy ??
                          appointment.dados?.statusFilaTasy ??
                          "pendente"}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {createdDate(appointment.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Status status={appointment.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <ViewSurgicalAppointmentButton appointment={appointment} />
                        <SurgicalPdfButton appointment={appointment} />
                        {appointment.doctorUserId === user?.id &&
                          appointment.status !== "cancelado" && (
                            <CancelSurgicalAppointmentButton appointmentId={appointment.id} />
                          )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </AppShell>
  );
}
