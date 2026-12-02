// Visibilidade de orçamentos por perfil, aplicada em toda consulta a portal.requests:
// Médico vê os que criou ou recebeu; Secretária vê os dos médicos atribuídos a ela;
// os demais perfis não são restringidos aqui.
export const requestScope = (perfil, userId) =>
  `(${perfil} NOT IN ('Médico','Secretária')
    OR (${perfil} = 'Médico' AND (created_by = ${userId} OR assigned_to = ${userId}))
    OR (${perfil} = 'Secretária' AND assigned_to IN
      (SELECT doctor_id FROM portal.secretary_doctors WHERE secretary_id = ${userId})))`;

// Operações do portal liberadas ao perfil Secretária; qualquer outra é recusada.
export const secretaryOperations = new Set([
  "listRequests",
  "getRequest",
  "getTimeline",
  "createRequest",
  "listDoctors",
  "getSettings",
  "getRequestEmails",
  "getMyTasyOptions",
  "saveMyTasyLink",
]);
