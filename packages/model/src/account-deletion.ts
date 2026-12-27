/**
 * The one switch for deleting accounts, for the web app, the server and the process that deletes for
 * good. As long as it is off, nobody can order a deletion and nothing carries one out.
 */
export const accountDeletion: { readonly isOffered: boolean } = { isOffered: false };
