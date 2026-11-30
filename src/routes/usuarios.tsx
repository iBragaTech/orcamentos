import { localAuthEnabled } from "@/lib/data/local-api";
import { TasyUserFields, type TasyUserLink } from "@/components/portal/tasy-user-fields";
import { UserTasyLinkDialog } from "@/components/portal/user-tasy-link-dialog";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, UserRoundCheck } from "lucide-react";
import { AppShell } from "@/components/portal/app-shell";
import { PageHeader } from "@/components/portal/page-header";
import { UserAvatar } from "@/components/portal/user-avatar";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useActivateUser,
  useCreateUser,
  useDeleteUser,
  useDoctors,
  usePortalUsers,
  useUpdateUser,
} from "@/lib/data/hooks";
import type { PortalUser } from "@/data/mock";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/usuarios")({
  head: () => ({
    meta: [
      { title: "Usuários — Portal de Orçamentos" },
      {
        name: "description",
        content:
          "Gerenciamento visual dos usuários do portal: administradores, comercial e médicos.",
      },
      { property: "og:title", content: "Usuários — Portal de Orçamentos" },
      {
        property: "og:description",
        content: "Perfis de acesso, status e último acesso dos usuários do portal interno.",
      },
    ],
  }),
  component: UsuariosPage,
});

const emptyTasyLink: TasyUserLink = {
  nmUsuario: "",
  cdPerfil: 0,
  cdEstabelecimento: 2,
  consultarTodosPacientes: false,
  cadastrarPacientes: false,
};

const perfilStyle: Record<string, string> = {
  Administrador: "bg-primary-soft text-accent-foreground ring-primary/25",
  Comercial: "bg-muted text-secondary-foreground ring-border",
  Médico: "bg-success-soft text-success ring-success/25",
  Gerais: "bg-primary-soft text-primary ring-primary/25",
  Secretária: "bg-warning-soft text-warning-foreground ring-warning/25",
};

// Médicos que a secretária pode representar ao criar orçamentos.
function SecretaryDoctorsField({
  idPrefix,
  value,
  onChange,
}: {
  idPrefix: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const { data: medicos = [], isLoading } = useDoctors();
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium leading-none">Médicos atribuídos</legend>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando médicos...</p>
      ) : medicos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum médico ativo cadastrado. Cadastre um médico antes de criar a secretária.
        </p>
      ) : (
        <div className="grid max-h-48 gap-1 overflow-y-auto rounded-md border border-border p-2">
          {medicos.map((m) => {
            const id = `${idPrefix}-medico-${m.id}`;
            const checked = value.includes(m.id);
            return (
              <label
                key={m.id}
                htmlFor={id}
                className="flex min-w-0 cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
              >
                <Checkbox
                  id={id}
                  checked={checked}
                  onCheckedChange={(next) =>
                    onChange(next === true ? [...value, m.id] : value.filter((v) => v !== m.id))
                  }
                />
                <span className="truncate">{m.nome}</span>
              </label>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        A secretária cria e acompanha orçamentos somente destes médicos.
      </p>
    </fieldset>
  );
}

function NewUserDialog() {
  const [open, setOpen] = useState(false);
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [perfil, setPerfil] = useState<PortalUser["perfil"] | "">("");
  const [medicoIds, setMedicoIds] = useState<string[]>([]);
  const [senha, setSenha] = useState("");
  const [adLogin, setAdLogin] = useState("");
  const [authSource, setAuthSource] = useState<"portal" | "ad">("portal");
  const [tasyLink, setTasyLink] = useState(emptyTasyLink);
  const create = useCreateUser();

  async function handleSave() {
    if (!nome.trim() || !email.trim() || !perfil) {
      toast.error("Preencha nome, e-mail e perfil.");
      return;
    }
    if (authSource === "ad" && !adLogin.trim()) {
      toast.error("Informe o usuário de rede (AD).");
      return;
    }
    if (perfil === "Secretária" && medicoIds.length === 0) {
      toast.error("Selecione ao menos um médico para a secretária.");
      return;
    }
    if (authSource === "portal" && senha.length < (localAuthEnabled ? 12 : 6)) {
      toast.error(
        `A senha inicial precisa ter pelo menos ${localAuthEnabled ? 12 : 6} caracteres.`,
      );
      return;
    }
    if (authSource === "portal" && localAuthEnabled && senha.length > 128) {
      toast.error("A senha inicial deve ter no máximo 128 caracteres.");
      return;
    }
    if (
      authSource === "portal" && localAuthEnabled &&
      (!tasyLink.nmUsuario.trim() ||
        !Number.isInteger(tasyLink.cdPerfil) ||
        tasyLink.cdPerfil < 1 ||
        !Number.isInteger(tasyLink.cdEstabelecimento) ||
        tasyLink.cdEstabelecimento < 1)
    ) {
      toast.error("Informe o usuário Tasy, o código do perfil e o estabelecimento.");
      return;
    }
    try {
      await create.mutateAsync({
        nome: nome.trim(),
        email: email.trim(),
        perfil,
        ...(perfil === "Secretária" ? { medicoIds } : {}),
        authSource,
        ...(authSource === "ad" ? { adLogin: adLogin.trim() } : {}),
        ...(authSource === "portal" ? { senha } : {}),
        ...(authSource === "portal" && localAuthEnabled ? tasyLink : {}),
      });
      toast.success("Usuário cadastrado.");
      setNome("");
      setEmail("");
      setPerfil("");
      setMedicoIds([]);
      setSenha("");
      setAdLogin("");
      setAuthSource("portal");
      setTasyLink(emptyTasyLink);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível cadastrar.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="w-full sm:w-auto">
          <Plus className="h-4 w-4" /> Novo usuário
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Novo usuário</DialogTitle>
          <DialogDescription>
            {authSource === "ad"
              ? "A conta será criada para acesso com usuário e senha da rede. No primeiro login, a pessoa selecionará os acessos que já possui no Tasy."
              : "O usuário poderá entrar no portal com o e-mail e a senha inicial informados."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="nome-usuario">Nome</Label>
            <Input
              id="nome-usuario"
              placeholder="Nome completo"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email-usuario">E-mail</Label>
            <Input
              id="email-usuario"
              type="email"
              placeholder="nome@hospital.exemplo"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {authSource !== "ad" && <div className="grid gap-2">
            <Label>Perfil</Label>
            <Select value={perfil} onValueChange={(v) => setPerfil(v as typeof perfil)}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Administrador">Administrador</SelectItem>
                <SelectItem value="Comercial">Comercial</SelectItem>
                <SelectItem value="Custos">Custos</SelectItem>
                <SelectItem value="Médico">Médico</SelectItem>
                <SelectItem value="Gerais">Gerais</SelectItem>
                <SelectItem value="Secretária">Secretária</SelectItem>
              </SelectContent>
            </Select>
          </div>}
          {authSource !== "ad" && perfil === "Secretária" && (
            <SecretaryDoctorsField idPrefix="novo" value={medicoIds} onChange={setMedicoIds} />
          )}
          <div className="grid gap-2">
            <Label>Autenticação</Label>
              <Select
                value={authSource}
                onValueChange={(v) => {
                  const next = v as "portal" | "ad";
                  setAuthSource(next);
                  setPerfil(next === "ad" ? "Gerais" : "");
                }}
              >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="portal">Usuário e senha do portal</SelectItem>
                {localAuthEnabled && (
                  <SelectItem value="ad">Usuário e senha da rede (AD)</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
          {localAuthEnabled && authSource === "portal" && <TasyUserFields value={tasyLink} onChange={setTasyLink} />}
          {authSource === "ad" && (
            <div className="grid gap-2">
              <Label htmlFor="usuario-ad">Usuário de rede (AD)</Label>
              <Input
                id="usuario-ad"
                autoComplete="username"
                placeholder="Ex.: arafaela ou usuario@dominio"
                value={adLogin}
                onChange={(e) => setAdLogin(e.target.value)}
              />
            </div>
          )}
          {authSource === "ad" && (
            <p className="text-sm text-muted-foreground">
              O perfil Gerais será atribuído automaticamente no primeiro acesso.
            </p>
          )}
          {authSource === "portal" && (
            <div className="grid gap-2">
              <Label htmlFor="senha-usuario">Senha inicial</Label>
              <Input
                id="senha-usuario"
                type="password"
                minLength={localAuthEnabled ? 12 : 6}
                maxLength={localAuthEnabled ? 128 : undefined}
                placeholder={localAuthEnabled ? "Mínimo 12 caracteres" : "Mínimo 6 caracteres"}
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
            </div>
          )}
          {authSource === "ad" && (
            <p className="text-sm text-muted-foreground">
              A pessoa entra com o usuário de rede e a senha do AD. O acesso depende da configuração
              LDAPS do servidor.
            </p>
          )}
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="outline" className="w-full sm:w-auto" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button className="w-full sm:w-auto" onClick={handleSave} disabled={create.isPending}>
            {create.isPending ? "Salvando..." : "Cadastrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({ user }: { user: PortalUser }) {
  const [open, setOpen] = useState(false);
  const [nome, setNome] = useState(user.nome);
  const [email, setEmail] = useState(user.email);
  const [perfil, setPerfil] = useState<PortalUser["perfil"]>(user.perfil);
  const [medicoIds, setMedicoIds] = useState<string[]>(user.medicoIds ?? []);
  const [authSource, setAuthSource] = useState<"portal" | "ad">(user.authSource ?? "portal");
  const [adLogin, setAdLogin] = useState(user.adLogin ?? "");
  const update = useUpdateUser();
  async function save() {
    if (perfil === "Secretária" && medicoIds.length === 0) {
      toast.error("Selecione ao menos um médico para a secretária.");
      return;
    }
    try {
      await update.mutateAsync({
        id: user.id,
        nome: nome.trim(),
        email: email.trim(),
        perfil,
        ...(perfil === "Secretária" ? { medicoIds } : {}),
        ...(localAuthEnabled && authSource === "ad"
          ? { authSource: "ad" as const, adLogin: adLogin.trim() }
          : {}),
      });
      toast.success("Perfil atualizado.");
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível atualizar o perfil.");
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setNome(user.nome);
          setEmail(user.email);
          setPerfil(user.perfil);
          setMedicoIds(user.medicoIds ?? []);
          setAuthSource(user.authSource ?? "portal");
          setAdLogin(user.adLogin ?? "");
          setOpen(true);
        }}
      >
        <Pencil className="h-4 w-4" />
        <span className="sr-only">Editar {user.nome}</span>
      </Button>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Editar usuário</DialogTitle>
          <DialogDescription>Altere os dados, o perfil e o método de acesso.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label>Nome</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>E-mail</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>Perfil</Label>
            <Select value={perfil} onValueChange={(v) => setPerfil(v as PortalUser["perfil"])}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Administrador">Administrador</SelectItem>
                <SelectItem value="Comercial">Comercial</SelectItem>
                <SelectItem value="Custos">Custos</SelectItem>
                <SelectItem value="Médico">Médico</SelectItem>
                <SelectItem value="Gerais">Gerais</SelectItem>
                <SelectItem value="Secretária">Secretária</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {perfil === "Secretária" && (
            <SecretaryDoctorsField
              idPrefix={`editar-${user.id}`}
              value={medicoIds}
              onChange={setMedicoIds}
            />
          )}
          {localAuthEnabled && (
            <>
              <div className="grid gap-2">
                <Label>Método de acesso</Label>
                {user.authSource === "ad" ? (
                  <Input value="Active Directory" disabled />
                ) : (
                  <Select
                    value={authSource}
                    onValueChange={(v) => setAuthSource(v as "portal" | "ad")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="portal">Senha do portal</SelectItem>
                      <SelectItem value="ad">Active Directory</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>
              {authSource === "ad" && (
                <div className="grid gap-2">
                  <Label htmlFor={`usuario-ad-${user.id}`}>Usuário de rede (AD)</Label>
                  <Input
                    id={`usuario-ad-${user.id}`}
                    value={adLogin}
                    onChange={(e) => setAdLogin(e.target.value)}
                    placeholder="Ex.: arafaela ou usuario@aeb.local"
                  />
                </div>
              )}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={update.isPending || !nome.trim() || !email.trim()}>
            {update.isPending ? "Salvando..." : "Salvar alterações"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteUserDialog({ user }: { user: PortalUser }) {
  const [open, setOpen] = useState(false);
  const remove = useDeleteUser();

  async function confirmDelete() {
    try {
      await remove.mutateAsync(user.id);
      toast.success(`Acesso de ${user.nome} removido.`);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir o usuário.");
    }
  }

  if (!user.ativo) return null;

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4 text-destructive" />
        <span className="sr-only">Excluir {user.nome}</span>
      </Button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir usuário?</AlertDialogTitle>
          <AlertDialogDescription>
            O acesso de <strong>{user.nome}</strong> será revogado e as sessões encerradas. Os
            orçamentos e demais registros históricos continuarão vinculados a este usuário.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
          <Button variant="destructive" onClick={confirmDelete} disabled={remove.isPending}>
            {remove.isPending ? "Excluindo..." : "Excluir usuário"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ActivateUserButton({ user }: { user: PortalUser }) {
  const activate = useActivateUser();
  if (user.ativo) return null;

  async function handleActivate() {
    try {
      await activate.mutateAsync(user.id);
      toast.success(`Acesso de ${user.nome} ativado.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível ativar o usuário.");
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={handleActivate} disabled={activate.isPending}>
      <UserRoundCheck className="h-4 w-4 text-success" />
      <span>Ativar</span>
    </Button>
  );
}

function UsuariosPage() {
  const { data: users = [] } = usePortalUsers();

  return (
    <AppShell>
      <PageHeader
        title="Usuários"
        description="Contas locais cadastradas por administradores e perfis AD provisionados no primeiro acesso."
        actions={<NewUserDialog />}
      />

      <div className="grid gap-3 md:hidden">
        {users.map((u) => (
          <div key={u.id} className="rounded-xl border border-border bg-card p-4 shadow-card">
            <div className="flex min-w-0 items-center gap-3">
              <UserAvatar name={u.nome} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{u.nome}</p>
                <p className="truncate text-xs text-muted-foreground">{u.email}</p>
              </div>
            </div>
            {localAuthEnabled && (
              <div className="mt-3">
                <p className="text-sm">
                  Tasy: {u.nmUsuario || "Sem vínculo"} {u.cdPerfil ? ` / ${u.cdPerfil}` : ""}
                </p>
                <UserTasyLinkDialog user={u} />
              </div>
            )}
            <div className="mt-3">
              <div className="flex gap-2">
                <EditUserDialog user={u} />
                <ActivateUserButton user={u} />
                <DeleteUserDialog user={u} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
                  perfilStyle[u.perfil],
                )}
              >
            {u.portalAccessReady === false ? "Aguardando perfil" : u.perfil}
              </span>
              <span className="text-xs text-muted-foreground">
                {u.ativo ? "Ativo" : "Inativo"} · {u.ultimoAcesso}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-card md:block">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>Nome</TableHead>
                <TableHead>E-mail</TableHead>
                <TableHead>Perfil</TableHead>
                {localAuthEnabled && <TableHead>Usuário / perfil Tasy</TableHead>}
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Último acesso</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar name={u.nome} className="h-8 w-8" />
                      <span className="truncate font-medium text-foreground">{u.nome}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{u.email}</TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
                        perfilStyle[u.perfil],
                      )}
                    >
                      {u.portalAccessReady === false ? "Aguardando perfil" : u.perfil}
                    </span>
                    {u.perfil === "Secretária" && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {(u.medicoIds ?? []).length === 1
                          ? "1 médico atribuído"
                          : `${(u.medicoIds ?? []).length} médicos atribuídos`}
                      </p>
                    )}
                  </TableCell>
                  {localAuthEnabled && (
                    <TableCell>
                      <p>
                        {u.nmUsuario || "Sem vínculo"} {u.cdPerfil ? ` / ${u.cdPerfil}` : ""}
                      </p>
                      <UserTasyLinkDialog user={u} />
                    </TableCell>
                  )}
                  <TableCell className="text-muted-foreground">
                    {u.ativo ? "Ativo" : "Inativo"}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    <div className="flex items-center justify-end gap-3">
                      {u.ultimoAcesso}
                      <EditUserDialog user={u} />
                      <ActivateUserButton user={u} />
                      <DeleteUserDialog user={u} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </AppShell>
  );
}
