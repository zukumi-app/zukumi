import { demoSignInSchema } from '@zukumi/model';
import { demoIssuer, demoPersons } from './demo-persons.ts';
import type { ExternalIdentity, IdentityProvider } from './identity-provider.ts';

/** Signs in whoever picks a demo person. The configuration keeps it away from real installations. */
export class DemoIdentityProvider implements IdentityProvider {
  async identify(input: unknown): Promise<ExternalIdentity | null> {
    const signIn = demoSignInSchema.safeParse(input);
    const person = demoPersons.find(({ key }) => signIn.success && key === signIn.data.person);
    return person === undefined
      ? null
      : { issuer: demoIssuer, subject: person.key, displayName: person.name };
  }
}
