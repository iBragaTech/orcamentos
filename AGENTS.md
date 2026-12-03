<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Portal data tables (orçamentos, pacientes, médicos, eventos, usuários, configurações) have no direct client access; the browser calls `portal_*` SECURITY DEFINER RPCs with the session token from `iniciar_sessao`, which validate the token and role server-side. Why: the app uses its own login, not Supabase Auth, so RLS cannot identify the caller.
- Every role or visibility rule must be implemented in both backends: the Lovable Cloud `portal_*` RPCs and the hospital install in `services/tasy-api/src/portal` (selected by `VITE_PORTAL_AUTH_MODE=local`). Why: the hospital runs the local backend, the preview runs Cloud, and they do not share code.
- Request visibility in the local backend goes through `requestScope` in `services/tasy-api/src/portal/request-scope.mjs`; never inline a per-role filter on `portal.requests`. Why: export, e-mail and operations queries must scope Médico and Secretária identically.
- Secretária is denied by default: Cloud RPCs check `portal_pode_ver_orcamento`, and the local dispatcher only runs operations listed in `secretaryOperations`. Why: new operations must not become reachable by that role by accident.
- Tasy patient search modes share the existing `pessoas-fisicas.buscar-cpf` operation and record scope; CPF preserves its single-record response while name/birth date and medical-record searches return bounded candidate lists. Why: existing hospital principals keep the same access permissions across search modes.
- Persist the OPME-only request flag in observations and the local Tasy selection payload; validate the optional primary procedure in the selection schema. Why: both storage modes retain the choice without requiring a new database column.
