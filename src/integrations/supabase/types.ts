export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      consultation_requests: {
        Row: {
          anatomo_patologico: string | null
          created_at: string
          cti: number | null
          data_desejada: string | null
          diaria: number | null
          doctor_id: string | null
          doctor_user_id: string | null
          equipe_multidisciplinar: string | null
          especialidade: string | null
          fisioterapia: number | null
          honorarios_medicos: number | null
          id: string
          numero: string
          obs_comercial: string | null
          obs_medico: string | null
          observacoes: string | null
          opme: string | null
          patient_id: string
          preenchido_comercial_em: string | null
          preenchido_medico_em: string | null
          reserva_sangue: string | null
          status: Database["public"]["Enums"]["request_status"]
          tempo_bloco: string | null
          tipo_consulta: string | null
          updated_at: string
          valor_hospitalar: number | null
        }
        Insert: {
          anatomo_patologico?: string | null
          created_at?: string
          cti?: number | null
          data_desejada?: string | null
          diaria?: number | null
          doctor_id?: string | null
          doctor_user_id?: string | null
          equipe_multidisciplinar?: string | null
          especialidade?: string | null
          fisioterapia?: number | null
          honorarios_medicos?: number | null
          id?: string
          numero: string
          obs_comercial?: string | null
          obs_medico?: string | null
          observacoes?: string | null
          opme?: string | null
          patient_id: string
          preenchido_comercial_em?: string | null
          preenchido_medico_em?: string | null
          reserva_sangue?: string | null
          status?: Database["public"]["Enums"]["request_status"]
          tempo_bloco?: string | null
          tipo_consulta?: string | null
          updated_at?: string
          valor_hospitalar?: number | null
        }
        Update: {
          anatomo_patologico?: string | null
          created_at?: string
          cti?: number | null
          data_desejada?: string | null
          diaria?: number | null
          doctor_id?: string | null
          doctor_user_id?: string | null
          equipe_multidisciplinar?: string | null
          especialidade?: string | null
          fisioterapia?: number | null
          honorarios_medicos?: number | null
          id?: string
          numero?: string
          obs_comercial?: string | null
          obs_medico?: string | null
          observacoes?: string | null
          opme?: string | null
          patient_id?: string
          preenchido_comercial_em?: string | null
          preenchido_medico_em?: string | null
          reserva_sangue?: string | null
          status?: Database["public"]["Enums"]["request_status"]
          tempo_bloco?: string | null
          tipo_consulta?: string | null
          updated_at?: string
          valor_hospitalar?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "consultation_requests_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_doctor_user_id_fkey"
            columns: ["doctor_user_id"]
            isOneToOne: false
            referencedRelation: "portal_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      doctors: {
        Row: {
          ativo: boolean
          created_at: string
          crm: string
          especialidade: string
          id: string
          nome: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          crm: string
          especialidade: string
          id?: string
          nome: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          crm?: string
          especialidade?: string
          id?: string
          nome?: string
          updated_at?: string
        }
        Relationships: []
      }
      institution_settings: {
        Row: {
          cnpj: string | null
          email_notificacoes: string | null
          endereco: string | null
          id: number
          nome: string | null
          telefone: string | null
          updated_at: string
        }
        Insert: {
          cnpj?: string | null
          email_notificacoes?: string | null
          endereco?: string | null
          id?: number
          nome?: string | null
          telefone?: string | null
          updated_at?: string
        }
        Update: {
          cnpj?: string | null
          email_notificacoes?: string | null
          endereco?: string | null
          id?: number
          nome?: string | null
          telefone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      patients: {
        Row: {
          cpf: string
          created_at: string
          email: string | null
          id: string
          nascimento: string | null
          nome: string
          telefone: string | null
          updated_at: string
        }
        Insert: {
          cpf: string
          created_at?: string
          email?: string | null
          id?: string
          nascimento?: string | null
          nome: string
          telefone?: string | null
          updated_at?: string
        }
        Update: {
          cpf?: string
          created_at?: string
          email?: string | null
          id?: string
          nascimento?: string | null
          nome?: string
          telefone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      portal_secretary_doctors: {
        Row: {
          created_at: string
          doctor_id: string
          secretary_id: string
        }
        Insert: {
          created_at?: string
          doctor_id: string
          secretary_id: string
        }
        Update: {
          created_at?: string
          doctor_id?: string
          secretary_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_secretary_doctors_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "portal_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_secretary_doctors_secretary_id_fkey"
            columns: ["secretary_id"]
            isOneToOne: false
            referencedRelation: "portal_users"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_sessions: {
        Row: {
          created_at: string
          expires_at: string
          token_hash: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "portal_users"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_users: {
        Row: {
          ativo: boolean
          created_at: string
          email: string
          id: string
          nome: string
          perfil: Database["public"]["Enums"]["user_profile"]
          senha_hash: string | null
          telefone: string | null
          ultimo_acesso: string | null
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          email: string
          id?: string
          nome: string
          perfil: Database["public"]["Enums"]["user_profile"]
          senha_hash?: string | null
          telefone?: string | null
          ultimo_acesso?: string | null
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          email?: string
          id?: string
          nome?: string
          perfil?: Database["public"]["Enums"]["user_profile"]
          senha_hash?: string | null
          telefone?: string | null
          ultimo_acesso?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      request_events: {
        Row: {
          concluido: boolean
          criado_em: string
          descricao: string | null
          id: string
          ordem: number
          request_id: string
          titulo: string
        }
        Insert: {
          concluido?: boolean
          criado_em?: string
          descricao?: string | null
          id?: string
          ordem?: number
          request_id: string
          titulo: string
        }
        Update: {
          concluido?: boolean
          criado_em?: string
          descricao?: string | null
          id?: string
          ordem?: number
          request_id?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "request_events_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      surgical_appointments: {
        Row: {
          created_at: string
          dados: Json | null
          desired_date: string
          doctor_name: string
          doctor_user_id: string
          id: string
          patient_cpf: string
          patient_name: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          dados?: Json | null
          desired_date: string
          doctor_name: string
          doctor_user_id: string
          id?: string
          patient_cpf: string
          patient_name: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dados?: Json | null
          desired_date?: string
          doctor_name?: string
          doctor_user_id?: string
          id?: string
          patient_cpf?: string
          patient_name?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "surgical_appointments_doctor_user_id_fkey"
            columns: ["doctor_user_id"]
            isOneToOne: false
            referencedRelation: "portal_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      atualizar_meu_perfil: {
        Args: {
          p_email: string
          p_id: string
          p_nome: string
          p_telefone: string
        }
        Returns: {
          email: string
          id: string
          nome: string
          telefone: string
        }[]
      }
      criar_agendamento_cirurgico:
        | {
            Args: {
              p_desired_date: string
              p_patient_cpf: string
              p_patient_name: string
              p_user_id: string
            }
            Returns: string
          }
        | {
            Args: {
              p_dados?: Json
              p_desired_date: string
              p_patient_cpf: string
              p_patient_name: string
              p_user_id: string
            }
            Returns: string
          }
      criar_usuario: {
        Args: {
          p_email: string
          p_nome: string
          p_perfil: Database["public"]["Enums"]["user_profile"]
          p_senha: string
        }
        Returns: {
          email: string
          id: string
          nome: string
          perfil: Database["public"]["Enums"]["user_profile"]
        }[]
      }
      definir_senha: {
        Args: { p_senha: string; p_user_id: string }
        Returns: undefined
      }
      encerrar_sessao: { Args: { p_token: string }; Returns: undefined }
      iniciar_sessao: {
        Args: { p_email: string; p_senha: string }
        Returns: {
          email: string
          id: string
          nome: string
          perfil: Database["public"]["Enums"]["user_profile"]
          telefone: string
          token: string
        }[]
      }
      listar_agendamentos_cirurgicos: {
        Args: { p_perfil: string; p_user_id: string }
        Returns: {
          created_at: string
          dados: Json
          desired_date: string
          doctor_name: string
          doctor_user_id: string
          id: string
          patient_cpf: string
          patient_name: string
          status: string
        }[]
      }
      portal_ativar_usuario: {
        Args: { p_id: string; p_token: string }
        Returns: undefined
      }
      portal_atualizar_usuario: {
        Args: {
          p_email: string
          p_id: string
          p_nome: string
          p_perfil: Database["public"]["Enums"]["user_profile"]
          p_token: string
        }
        Returns: undefined
      }
      portal_criar_orcamento: {
        Args: { p_dados: Json; p_token: string }
        Returns: string
      }
      portal_definir_medicos_secretaria: {
        Args: { p_medicos: string[]; p_token: string; p_user_id: string }
        Returns: undefined
      }
      portal_excluir_usuario: {
        Args: { p_id: string; p_token: string }
        Returns: undefined
      }
      portal_inativar_orcamento: {
        Args: { p_id: string; p_motivo: string; p_token: string }
        Returns: undefined
      }
      portal_linha_do_tempo: {
        Args: { p_id: string; p_token: string }
        Returns: {
          concluido: boolean
          criado_em: string
          descricao: string
          ordem: number
          titulo: string
        }[]
      }
      portal_listar_medicos: {
        Args: { p_token: string }
        Returns: {
          ativo: boolean
          id: string
          nome: string
        }[]
      }
      portal_listar_orcamentos: { Args: { p_token: string }; Returns: Json }
      portal_listar_usuarios: {
        Args: { p_token: string }
        Returns: {
          ativo: boolean
          email: string
          id: string
          nome: string
          perfil: Database["public"]["Enums"]["user_profile"]
          ultimo_acesso: string
        }[]
      }
      portal_listar_vinculos_secretarias: {
        Args: { p_token: string }
        Returns: {
          doctor_id: string
          secretary_id: string
        }[]
      }
      portal_obter_configuracoes: {
        Args: { p_token: string }
        Returns: {
          cnpj: string
          email_notificacoes: string
          endereco: string
          nome: string
          telefone: string
        }[]
      }
      portal_obter_orcamento: {
        Args: { p_id: string; p_token: string }
        Returns: Json
      }
      portal_orcamento_json: {
        Args: {
          r: Database["public"]["Tables"]["consultation_requests"]["Row"]
        }
        Returns: Json
      }
      portal_pode_ver_orcamento: {
        Args: {
          p_doctor: string
          p_perfil: Database["public"]["Enums"]["user_profile"]
          p_uid: string
        }
        Returns: boolean
      }
      portal_salvar_configuracoes: {
        Args: {
          p_cnpj: string
          p_email_notificacoes: string
          p_endereco: string
          p_nome: string
          p_telefone: string
          p_token: string
        }
        Returns: undefined
      }
      portal_salvar_honorarios: {
        Args: { p_dados: Json; p_id: string; p_token: string }
        Returns: undefined
      }
      portal_salvar_valor_hospitalar: {
        Args: { p_id: string; p_obs: string; p_token: string; p_valor: number }
        Returns: undefined
      }
      portal_usuario_da_sessao: {
        Args: { p_token: string }
        Returns: {
          id: string
          perfil: Database["public"]["Enums"]["user_profile"]
        }[]
      }
      verificar_login: {
        Args: { p_email: string; p_senha: string }
        Returns: {
          email: string
          id: string
          nome: string
          perfil: Database["public"]["Enums"]["user_profile"]
          telefone: string
        }[]
      }
    }
    Enums: {
      request_status:
        | "pendente"
        | "em_analise"
        | "aguardando_medico"
        | "aguardando_comercial"
        | "concluido"
        | "inativo"
      user_profile:
        | "administrador"
        | "comercial"
        | "medico"
        | "gerais"
        | "secretaria"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      request_status: [
        "pendente",
        "em_analise",
        "aguardando_medico",
        "aguardando_comercial",
        "concluido",
        "inativo",
      ],
      user_profile: [
        "administrador",
        "comercial",
        "medico",
        "gerais",
        "secretaria",
      ],
    },
  },
} as const
