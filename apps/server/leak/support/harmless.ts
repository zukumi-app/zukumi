/** Reading the settings is among the exercises. */
export const noBoards = {
  harmless:
    'Answers with nothing, the time of a deletion, the settings or the picture of a person.',
} as const;

/** Only knows members, projects and rights, and reading them is among the exercises. */
export const aboutTeams = {
  harmless: 'Answers with nothing or the name and look that were just sent, never with a board.',
} as const;

/** The way to the sign-in service and back. */
export const signInService = {
  'GET /auth/oidc/start': { harmless: 'Only leads to the sign-in service.' },
  'GET /auth/oidc/callback': { harmless: 'Only leads to a page, with a reason if it failed.' },
  'GET /auth/oidc/leave': { harmless: 'Only leads to a page.' },
} as const;
