-- Keep enum additions separate from functions that use the new values.
ALTER TYPE public.user_profile ADD VALUE IF NOT EXISTS 'gerais';
ALTER TYPE public.user_profile ADD VALUE IF NOT EXISTS 'secretaria';
