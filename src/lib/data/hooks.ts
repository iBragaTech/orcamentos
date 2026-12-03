// Hooks de leitura/escrita do portal. Todas as telas consomem o repositório
// através daqui — a origem dos dados pode mudar sem tocar na interface.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/lib/auth/session";
import {
  repository,
  type DoctorFeesInput,
  type InstitutionSettings,
  type NewRequestInput,
  type TasyUserOptions,
} from "./repository";
import type { NewSurgicalAppointmentInput } from "@/data/surgical-appointments";

export function useRequests() {
  const { user } = useSession();
  const isMedico = user?.perfil === "Médico";
  const nome = user?.nome;
  return useQuery({
    queryKey: ["requests"],
    refetchInterval: 30000,
    queryFn: () => repository.listRequests(),
    enabled: !!user && !user.needsTasyLink,
    select: (rows) => (isMedico ? rows.filter((r) => r.medico === nome) : rows),
  });
}

export function useMyTasyOptions(enabled: boolean) {
  return useQuery<TasyUserOptions>({
    queryKey: ["my_tasy_options"],
    queryFn: () => repository.getMyTasyOptions(),
    enabled,
    retry: false,
  });
}

export function useSaveMyTasyLink() {
  const qc = useQueryClient();
  const { updateUser } = useSession();
  return useMutation({
    mutationFn: (input: { cdPerfil: number; cdEstabelecimento: number }) =>
      repository.saveMyTasyLink(input),
    onSuccess: (result) => {
      updateUser({
        needsTasyLink: result.needsTasyLink,
        needsPortalApproval: result.needsPortalApproval,
        tasyLinked: result.tasyLinked,
      });
      void qc.invalidateQueries({ queryKey: ["requests"] });
      void qc.invalidateQueries({ queryKey: ["my_tasy_options"] });
      void qc.invalidateQueries({ queryKey: ["tasy"] });
    },
  });
}

export function useRequest(id: string) {
  return useQuery({
    queryKey: ["requests", id],
    queryFn: () => repository.getRequest(id),
    refetchInterval: 15000,
  });
}

export function useTimeline(id: string) {
  return useQuery({
    queryKey: ["timeline", id],
    queryFn: () => repository.getTimeline(id),
    refetchInterval: 30000,
  });
}

export function useDoctors() {
  return useQuery({ queryKey: ["doctors"], queryFn: () => repository.listDoctors() });
}

export function usePortalUsers() {
  return useQuery({ queryKey: ["portal_users"], queryFn: () => repository.listUsers() });
}

export function useSettings(enabled = true) {
  return useQuery({ queryKey: ["settings"], queryFn: () => repository.getSettings(), enabled });
}

export function useSurgicalAppointments() {
  const { user } = useSession();
  const allowed = Boolean(
    user &&
    (user.needsPortalApproval ||
      ["Administrador", "Médico", "Gerais", "Secretária"].includes(user.perfil)),
  );
  return useQuery({
    queryKey: ["surgical_appointments"],
    queryFn: () => repository.listSurgicalAppointments(),
    enabled: allowed,
    refetchInterval: (query) =>
      query.state.data?.some((item) => item.dados?.statusFilaTasy === "pendente") ? 5000 : false,
  });
}

export function useCreateSurgicalAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: NewSurgicalAppointmentInput) => repository.createSurgicalAppointment(input),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["surgical_appointments"] }),
  });
}

export function useCancelSurgicalAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repository.cancelSurgicalAppointment(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["surgical_appointments"] }),
  });
}

function useInvalidateRequests() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["requests"] });
    void qc.invalidateQueries({ queryKey: ["timeline"] });
  };
}

export function useCreateRequest() {
  const invalidate = useInvalidateRequests();
  return useMutation({
    mutationFn: (input: NewRequestInput) => repository.createRequest(input),
    onSuccess: invalidate,
  });
}

export function useSaveDoctorFees() {
  const invalidate = useInvalidateRequests();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: DoctorFeesInput }) =>
      repository.saveDoctorFees(id, input),
    onSuccess: invalidate,
  });
}

export function useSaveHospitalValue() {
  const invalidate = useInvalidateRequests();
  return useMutation({
    mutationFn: ({ id, valor, obs }: { id: string; valor: number | null; obs: string }) =>
      repository.saveHospitalValue(id, valor, obs),
    onSuccess: invalidate,
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      nome: string;
      email: string;
      perfil: "Administrador" | "Comercial" | "Médico" | "Custos" | "Gerais" | "Secretária";
      medicoIds?: string[];
      authSource?: "portal" | "ad";
      adLogin?: string;
      senha?: string;
      nmUsuario?: string;
      cdPerfil?: number;
      cdEstabelecimento?: number;
      consultarTodosPacientes?: boolean;
      cadastrarPacientes?: boolean;
    }) => repository.createUser(input),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["portal_users"] });
      void qc.invalidateQueries({ queryKey: ["doctors"] });
    },
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: string;
      nome: string;
      email: string;
      perfil: "Administrador" | "Comercial" | "Médico" | "Custos" | "Gerais" | "Secretária";
      medicoIds?: string[];
      authSource?: "ad";
      adLogin?: string;
    }) => repository.updateUser(input),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["portal_users"] });
      void qc.invalidateQueries({ queryKey: ["doctors"] });
    },
  });
}

export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repository.deleteUser(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["portal_users"] }),
  });
}

export function useActivateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repository.activateUser(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["portal_users"] }),
  });
}

export function useUpdateMyProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; nome: string; email: string; telefone: string }) =>
      repository.updateMyProfile(input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["portal_users"] }),
  });
}

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: InstitutionSettings) => repository.saveSettings(input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["settings"] }),
  });
}
