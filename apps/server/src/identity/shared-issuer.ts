/** The address speaks for many organizations at once, so the administration of any could let people in. */
export class SharedIssuer extends Error {
  override readonly name = 'SharedIssuer';

  constructor() {
    super('The issuer stands for more than one organization');
  }
}
