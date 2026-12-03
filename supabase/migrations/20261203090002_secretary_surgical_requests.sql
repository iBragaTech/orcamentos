ALTER TABLE public.surgical_appointments ADD COLUMN IF NOT EXISTS dados jsonb;

CREATE OR REPLACE FUNCTION public.portal_listar_agendamentos_cirurgicos(p_token text)
RETURNS TABLE (
  id uuid, patient_name text, patient_cpf text, doctor_user_id uuid, doctor_name text,
  desired_date date, status text, created_at timestamptz, dados jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_uid uuid; v_perfil user_profile;
BEGIN
  SELECT s.id,s.perfil INTO v_uid,v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil NOT IN ('administrador','medico','gerais','secretaria') THEN
    RAISE EXCEPTION 'Perfil sem acesso às solicitações cirúrgicas.' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT a.id,a.patient_name,a.patient_cpf,a.doctor_user_id,a.doctor_name,
    a.desired_date,a.status,a.created_at,a.dados
  FROM public.surgical_appointments a
  WHERE v_perfil='administrador'
     OR a.doctor_user_id=v_uid
     OR (v_perfil='secretaria' AND EXISTS (
       SELECT 1 FROM public.portal_secretary_doctors sd
       WHERE sd.secretary_id=v_uid AND sd.doctor_id=a.doctor_user_id))
  ORDER BY a.desired_date,a.created_at DESC;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_listar_agendamentos_cirurgicos(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_listar_agendamentos_cirurgicos(text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.portal_criar_agendamento_cirurgico(
  p_token text,p_patient_name text,p_patient_cpf text,p_desired_date date,
  p_doctor_user_id uuid DEFAULT NULL,p_dados jsonb DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_uid uuid; v_perfil user_profile; v_doctor uuid; v_name text; v_id uuid;
BEGIN
  SELECT s.id,s.perfil INTO v_uid,v_perfil FROM public.portal_usuario_da_sessao(p_token) s;
  IF v_perfil IN ('medico','gerais') THEN v_doctor:=v_uid;
  ELSIF v_perfil='secretaria' THEN
    SELECT u.id,u.nome INTO v_doctor,v_name FROM public.portal_users u
    JOIN public.portal_secretary_doctors sd ON sd.doctor_id=u.id AND sd.secretary_id=v_uid
    WHERE u.id=p_doctor_user_id AND u.perfil='medico' AND u.ativo;
    IF v_doctor IS NULL THEN RAISE EXCEPTION 'Este médico não está atribuído a você.' USING ERRCODE='42501'; END IF;
  ELSE RAISE EXCEPTION 'Somente médicos, usuários Gerais e secretárias podem solicitar agendamentos cirúrgicos.' USING ERRCODE='42501';
  END IF;
  IF v_name IS NULL THEN SELECT nome INTO v_name FROM public.portal_users WHERE id=v_doctor; END IF;
  IF char_length(btrim(p_patient_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Informe o nome do paciente.'; END IF;
  IF p_patient_cpf !~ '^[0-9]{11}$' THEN RAISE EXCEPTION 'CPF inválido.'; END IF;
  IF p_desired_date < current_date THEN RAISE EXCEPTION 'A data desejada não pode estar no passado.'; END IF;
  INSERT INTO public.surgical_appointments(patient_name,patient_cpf,doctor_user_id,doctor_name,desired_date,dados)
  VALUES(btrim(p_patient_name),p_patient_cpf,v_doctor,v_name,p_desired_date,p_dados) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_criar_agendamento_cirurgico(text,text,text,date,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_criar_agendamento_cirurgico(text,text,text,date,uuid,jsonb) TO anon,authenticated,service_role;
