import { demoSignInSchema } from '@zukumi/model/service';
import { demoIssuer, demoPersons } from './demo-persons.ts';
import type { ExternalIdentity, IdentityProvider } from './identity-provider.ts';

/** Signs in whoever picks a demo person. The configuration keeps it away from real installations. */
export class DemoIdentityProvider implements IdentityProvider {
  readonly persons = demoPersons.map((person) => ({
    ...person,
    picture: `/auth/demo/${person.key}/picture`,
  }));

  identify(input: unknown): Promise<ExternalIdentity | null> {
    const subject = demoSignInSchema.safeParse(input).data?.person ?? '';
    // Tests have the same people several times, with a number. Anywhere else, those have no account.
    const person = demoPersons.find(({ key }) => key === subject.replace(/-\d+$/, ''));
    const identity =
      person === undefined ? null : { issuer: demoIssuer, subject, displayName: person.name };
    return Promise.resolve(identity);
  }
}
