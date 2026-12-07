ALTER TABLE public.consultation_requests
  ADD COLUMN IF NOT EXISTS requested_by_user_id uuid REFERENCES public.portal_users(id);

CREATE TABLE public.portal_secretary_doctors (
  secretary_id uuid NOT NULL REFERENCES public.portal_users(id) ON DELETE CASCADE,
  doctor_id uuid NOT NULL REFERENCES public.portal_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (secretary_id, doctor_id)
);
GRANT ALL ON public.portal_secretary_doctors TO service_role;
REVOKE ALL ON public.portal_secretary_doctors FROM anon, authenticated;
ALTER TABLE public.portal_secretary_doctors ENABLE ROW LEVEL SECURITY;

-- Secretária só alcança orçamentos dos médicos atribuídos a ela; demais perfis não mudam.
CREATE OR REPLACE FUNCTION public.portal_pode_ver_orcamento(p_uid uuid, p_perfil user_profile, p_doctor uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_perfil::text <> 'secretaria' OR EXISTS (
    SELECT 1 FROM public.portal_secretary_doctors sd
     WHERE sd.secretary_id = p_uid AND sd.doctor_id = p_doctor)
$$;
REVOKE EXECUTE ON FUNCTION public.portal_pode_ver_orcamento(uuid, user_profile, uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.portal_pode_ver_orcamento(
  p_uid uuid, p_perfil user_profile, p_doctor uuid, p_solicitante uuid
)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE p_perfil::text
    WHEN 'secretaria' THEN EXISTS (
      SELECT 1 FROM public.portal_secretary_doctors sd
      WHERE sd.secretary_id=p_uid AND sd.doctor_id=p_doctor)
    WHEN 'gerais' THEN p_solicitante=p_uid
    ELSE true
  END
$$;
REVOKE EXECUTE ON FUNCTION public.portal_pode_ver_orcamento(uuid, user_profile, uuid, uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.portal_listar_medicos(p_token text)
RETURNS TABLE(id uuid, nome text, ativo boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_perfil user_profile;
BEGIN
  SELECT s.id, s.perfil INTO v_uid, v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  RETURN QUERY SELECT u.id, u.nome, u.ativo FROM public.portal_users u
    WHERE u.perfil = 'medico' AND u.ativo
      AND public.portal_pode_ver_orcamento(v_uid, v_perfil, u.id)
    ORDER BY u.nome;
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_listar_orcamentos(p_token text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_perfil user_profile;
BEGIN
  SELECT s.id, s.perfil INTO v_uid, v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  RETURN coalesce((SELECT jsonb_agg(public.portal_orcamento_json(r) ORDER BY r.created_at DESC)
                     FROM public.consultation_requests r
                    WHERE public.portal_pode_ver_orcamento(v_uid, v_perfil, r.doctor_user_id, r.requested_by_user_id)), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_obter_orcamento(p_token text, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_perfil user_profile;
BEGIN
  SELECT s.id, s.perfil INTO v_uid, v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  RETURN (SELECT public.portal_orcamento_json(r) FROM public.consultation_requests r
           WHERE r.id = p_id AND public.portal_pode_ver_orcamento(v_uid, v_perfil, r.doctor_user_id, r.requested_by_user_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_linha_do_tempo(p_token text, p_id uuid)
RETURNS TABLE(titulo text, descricao text, concluido boolean, criado_em timestamp with time zone, ordem integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_perfil user_profile;
BEGIN
  SELECT s.id, s.perfil INTO v_uid, v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  RETURN QUERY SELECT e.titulo, e.descricao, e.concluido, e.criado_em, e.ordem
    FROM public.request_events e
    JOIN public.consultation_requests r ON r.id = e.request_id
   WHERE e.request_id = p_id
     AND public.portal_pode_ver_orcamento(v_uid, v_perfil, r.doctor_user_id, r.requested_by_user_id)
   ORDER BY e.ordem;
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_inativar_orcamento(p_token text, p_id uuid, p_motivo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_perfil user_profile;
BEGIN
  SELECT s.id, s.perfil INTO v_uid, v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil::text = 'secretaria' THEN
    RAISE EXCEPTION 'Seu perfil não pode inativar orçamentos.' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_motivo, ''))) = 0 OR length(p_motivo) > 2000 THEN
    RAISE EXCEPTION 'Informe o motivo da inativação.';
  END IF;
  UPDATE public.consultation_requests r SET status = 'inativo'
   WHERE r.id = p_id
     AND public.portal_pode_ver_orcamento(v_uid, v_perfil, r.doctor_user_id, r.requested_by_user_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Orçamento não encontrado.'; END IF;
  INSERT INTO public.request_events (request_id, titulo, descricao, ordem)
  VALUES (p_id, 'Orçamento inativado', trim(p_motivo), 9);
END;
$$;

CREATE OR REPLACE FUNCTION public.portal_criar_orcamento(p_token text, p_dados jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_patient uuid;
  v_id uuid;
  v_medico jsonb := p_dados -> 'medico';
  v_por_medico boolean;
  v_uid uuid;
  v_perfil user_profile;
  v_doctor uuid;
BEGIN
  SELECT s.id, s.perfil INTO v_uid, v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil::text = 'gerais' THEN
    RAISE EXCEPTION 'O perfil Gerais não pode criar orçamentos.' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_dados->>'nome', ''))) < 3 OR length(trim(coalesce(p_dados->>'nome', ''))) > 200 THEN
    RAISE EXCEPTION 'Informe o nome do paciente.';
  END IF;
  IF length(trim(coalesce(p_dados->>'cpf', ''))) NOT BETWEEN 11 AND 20 THEN
    RAISE EXCEPTION 'CPF inválido.';
  END IF;
  IF length(coalesce(p_dados->>'observacoes', '')) > 20000 THEN
    RAISE EXCEPTION 'Observações muito longas.';
  END IF;
  IF coalesce((p_dados->>'somenteOpme')::boolean, false)
     AND jsonb_array_length(coalesce(p_dados->'opmeItems', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um item de OPME.' USING ERRCODE = '23514';
  END IF;

  IF v_perfil = 'medico' THEN
    v_doctor := v_uid;
  ELSE
    IF nullif(p_dados->>'medicoUserId', '') IS NULL THEN
      RAISE EXCEPTION 'Selecione o médico solicitante.';
    END IF;
    SELECT u.id INTO v_doctor FROM public.portal_users u
     WHERE u.id = (p_dados->>'medicoUserId')::uuid AND u.perfil = 'medico' AND u.ativo;
    IF v_doctor IS NULL THEN
      RAISE EXCEPTION 'Médico solicitante inválido ou inativo.';
    END IF;
    -- Secretária só cria orçamentos para os médicos atribuídos a ela.
    IF NOT public.portal_pode_ver_orcamento(v_uid, v_perfil, v_doctor) THEN
      RAISE EXCEPTION 'Este médico não está atribuído a você.' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_por_medico := p_dados->>'origem' = 'medico' AND v_medico IS NOT NULL AND jsonb_typeof(v_medico) = 'object';

  INSERT INTO public.patients (nome, cpf, telefone, nascimento)
  VALUES (trim(p_dados->>'nome'), trim(p_dados->>'cpf'),
          nullif(p_dados->>'telefone', ''), nullif(p_dados->>'nascimento', '')::date)
  ON CONFLICT (cpf) DO UPDATE
    SET nome = EXCLUDED.nome, telefone = EXCLUDED.telefone, nascimento = EXCLUDED.nascimento
  RETURNING id INTO v_patient;

  INSERT INTO public.consultation_requests (
    numero, patient_id, doctor_user_id, requested_by_user_id, especialidade, tipo_consulta, data_desejada, observacoes, status,
    honorarios_medicos, diaria, cti, opme, anatomo_patologico, reserva_sangue,
    equipe_multidisciplinar, fisioterapia, tempo_bloco, obs_medico, preenchido_medico_em)
  VALUES (
    'SOL-' || extract(year FROM now())::int || '-' || (floor(random() * 9000) + 1000)::int,
    v_patient,
    v_doctor,
    v_uid,
    nullif(p_dados->>'especialidade', ''),
    nullif(p_dados->>'tipoConsulta', ''),
    nullif(p_dados->>'dataDesejada', '')::date,
    nullif(p_dados->>'observacoes', ''),
    CASE WHEN v_por_medico THEN 'aguardando_comercial'::request_status ELSE 'aguardando_medico'::request_status END,
    CASE WHEN v_por_medico THEN (v_medico->>'honorariosMedicos')::numeric END,
    CASE WHEN v_por_medico THEN (v_medico->>'diaria')::numeric END,
    CASE WHEN v_por_medico THEN (v_medico->>'cti')::numeric END,
    CASE WHEN v_por_medico THEN v_medico->>'opme' END,
    CASE WHEN v_por_medico THEN v_medico->>'anatomoPatologico' END,
    CASE WHEN v_por_medico THEN v_medico->>'reservaSangue' END,
    CASE WHEN v_por_medico THEN v_medico->>'equipeMultidisciplinar' END,
    CASE WHEN v_por_medico THEN (v_medico->>'fisioterapia')::integer END,
    CASE WHEN v_por_medico THEN v_medico->>'tempoBloco' END,
    CASE WHEN v_por_medico THEN v_medico->>'obsMedico' END,
    CASE WHEN v_por_medico THEN now() END)
  RETURNING id INTO v_id;

  IF v_por_medico THEN
    INSERT INTO public.request_events (request_id, titulo, descricao, ordem) VALUES
      (v_id, 'Solicitação criada',
       CASE WHEN v_perfil::text = 'secretaria' THEN 'Registrada pela secretária do médico' ELSE 'Registrada pelo médico responsável' END, 1),
      (v_id, 'Honorários preenchidos',
       CASE WHEN v_perfil::text = 'secretaria' THEN 'Valores informados na criação pela secretária do médico' ELSE 'Valores informados na criação pelo médico' END, 3),
      (v_id, 'Enviada ao Comercial', 'Aguardando valores hospitalares', 4);
  ELSE
    INSERT INTO public.request_events (request_id, titulo, descricao, ordem) VALUES
      (v_id, 'Solicitação criada', 'Registrada no portal', 1),
      (v_id, 'Solicitação enviada ao médico', 'Encaminhada para preenchimento de honorários', 2);
  END IF;
  RETURN v_id;
END;
$$;

-- Vínculos secretária → médicos (somente Administrador).
CREATE OR REPLACE FUNCTION public.portal_listar_vinculos_secretarias(p_token text)
RETURNS TABLE(secretary_id uuid, doctor_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perfil user_profile;
BEGIN
  SELECT s.perfil INTO v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil <> 'administrador' THEN
    RAISE EXCEPTION 'Somente administradores podem listar os médicos das secretárias.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT sd.secretary_id, sd.doctor_id FROM public.portal_secretary_doctors sd;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_listar_vinculos_secretarias(text) FROM public;
GRANT EXECUTE ON FUNCTION public.portal_listar_vinculos_secretarias(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.portal_definir_medicos_secretaria(p_token text, p_user_id uuid, p_medicos uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perfil user_profile;
BEGIN
  SELECT s.perfil INTO v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil <> 'administrador' THEN
    RAISE EXCEPTION 'Somente administradores podem atribuir médicos.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.portal_users u WHERE u.id = p_user_id AND u.perfil::text = 'secretaria') THEN
    RAISE EXCEPTION 'Só é possível atribuir médicos a usuários com perfil Secretária.' USING ERRCODE = '23514';
  END IF;
  IF coalesce(array_length(p_medicos, 1), 0) > 500 THEN
    RAISE EXCEPTION 'Quantidade de médicos acima do permitido.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(coalesce(p_medicos, '{}'::uuid[])) m
     WHERE NOT EXISTS (SELECT 1 FROM public.portal_users u WHERE u.id = m AND u.perfil = 'medico')
  ) THEN
    RAISE EXCEPTION 'Médico atribuído inválido.' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.portal_secretary_doctors WHERE secretary_id = p_user_id;
  INSERT INTO public.portal_secretary_doctors (secretary_id, doctor_id)
  SELECT DISTINCT p_user_id, m FROM unnest(coalesce(p_medicos, '{}'::uuid[])) m;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_definir_medicos_secretaria(text, uuid, uuid[]) FROM public;
GRANT EXECUTE ON FUNCTION public.portal_definir_medicos_secretaria(text, uuid, uuid[]) TO anon, authenticated, service_role;

-- Gestão de usuários pelo Administrador (edição, exclusão e reativação).
CREATE OR REPLACE FUNCTION public.portal_atualizar_usuario(
  p_token text, p_id uuid, p_nome text, p_email text, p_perfil user_profile
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perfil user_profile;
BEGIN
  SELECT s.perfil INTO v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil <> 'administrador' THEN
    RAISE EXCEPTION 'Somente administradores podem editar usuários.' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_nome, ''))) NOT BETWEEN 1 AND 200 OR length(trim(coalesce(p_email, ''))) NOT BETWEEN 3 AND 254 THEN
    RAISE EXCEPTION 'Informe nome e e-mail válidos.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.portal_users u WHERE lower(u.email) = lower(trim(p_email)) AND u.id <> p_id) THEN
    RAISE EXCEPTION 'Já existe um usuário com este e-mail.' USING ERRCODE = '23505';
  END IF;
  UPDATE public.portal_users
    SET nome = trim(p_nome), email = lower(trim(p_email)), perfil = p_perfil
    WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  -- Vínculos só valem enquanto os perfis forem Secretária e Médico.
  IF p_perfil::text <> 'secretaria' THEN
    DELETE FROM public.portal_secretary_doctors WHERE secretary_id = p_id;
  END IF;
  IF p_perfil::text <> 'medico' THEN
    DELETE FROM public.portal_secretary_doctors WHERE doctor_id = p_id;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_atualizar_usuario(text, uuid, text, text, user_profile) FROM public;
GRANT EXECUTE ON FUNCTION public.portal_atualizar_usuario(text, uuid, text, text, user_profile) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.portal_excluir_usuario(p_token text, p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_perfil user_profile;
  v_target public.portal_users%ROWTYPE;
  v_admin_count integer;
BEGIN
  SELECT s.id, s.perfil INTO v_user_id, v_perfil
    FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil <> 'administrador' THEN
    RAISE EXCEPTION 'Somente administradores podem excluir usuários.' USING ERRCODE = '42501';
  END IF;
  IF p_id = v_user_id THEN
    RAISE EXCEPTION 'Não é possível excluir o próprio usuário.' USING ERRCODE = '23514';
  END IF;

  LOCK TABLE public.portal_users IN EXCLUSIVE MODE;
  SELECT * INTO v_target FROM public.portal_users WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT v_target.ativo THEN
    RAISE EXCEPTION 'Este usuário já está inativo.' USING ERRCODE = '23514';
  END IF;
  IF v_target.perfil = 'administrador' THEN
    SELECT count(*) INTO v_admin_count FROM public.portal_users
      WHERE perfil = 'administrador' AND ativo;
    IF v_admin_count <= 1 THEN
      RAISE EXCEPTION 'Não é possível excluir o último administrador ativo.' USING ERRCODE = '23514';
    END IF;
  END IF;
  UPDATE public.portal_users SET ativo = false WHERE id = p_id;
  DELETE FROM public.portal_sessions WHERE user_id = p_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_excluir_usuario(text, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.portal_excluir_usuario(text, uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.portal_ativar_usuario(p_token text, p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perfil user_profile;
BEGIN
  SELECT s.perfil INTO v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil <> 'administrador' THEN
    RAISE EXCEPTION 'Somente administradores podem ativar usuários.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.portal_users SET ativo = true WHERE id = p_id AND ativo = false;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.portal_users WHERE id = p_id) THEN
      RAISE EXCEPTION 'Este usuário já está ativo.' USING ERRCODE = '23514';
    END IF;
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_ativar_usuario(text, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.portal_ativar_usuario(text, uuid) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
