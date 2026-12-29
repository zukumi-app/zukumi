import {
  createServer,
  request,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { LookupFunction } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadPicture, type Network, type PictureSource } from './download-picture.ts';

const picture = Buffer.from('bytes of a picture');
const singlePoint = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);
const url = new URL('https://pictures.example.org/people/4711?size=96');
const named: PictureSource = { from: 'claim', url };
const chosen: PictureSource = { from: 'address', url, accessToken: 'secret' };

const answer = vi.fn<RequestListener>();
let server: Server;
let network: Network;

/** Leads to the server of the test, whatever address is asked for. */
beforeEach(async () => {
  server = createServer(answer);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const place = server.address();
  if (place === null || typeof place === 'string') throw new Error('The server has no port');
  const { port } = place;
  network = {
    connect: (asked, options, answered) =>
      request(
        { ...options, host: '127.0.0.1', port, path: `${asked.pathname}${asked.search}` },
        answered,
      ),
    lookup: (_name, _options, done) => {
      done(null, '127.0.0.1', 4);
    },
  };
});

afterEach(async () => {
  answer.mockReset();
  server.closeAllConnections();
  await new Promise((resolve) => {
    server.close(resolve);
  });
});

function answerWith(status: number, body: Buffer = Buffer.alloc(0), headers = {}): void {
  answer.mockImplementation((_request, response) => {
    response.writeHead(status, headers).end(body);
  });
}

it('ZUG-01: with a picture at the address should return its bytes', async () => {
  answerWith(200, picture);

  const bytes = await downloadPicture(named, network);

  expect(bytes).toEqual(picture);
  expect(answer.mock.calls[0]?.[0].url).toBe('/people/4711?size=96');
});

it.each([
  ['with an address of the operator should send the token', chosen, 'Bearer secret'],
  ['with an address from an answer should send none', named, undefined],
])('ZUG-01: %s', async (_case, source, expected) => {
  answerWith(200, picture);

  await downloadPicture(source, network);

  expect(answer.mock.calls[0]?.[0].headers.authorization).toBe(expected);
});

it.each([
  ['nothing found', 404, Buffer.alloc(0)],
  ['something gone', 410, Buffer.alloc(0)],
  ['no content', 204, Buffer.alloc(0)],
  ['an empty answer', 200, Buffer.alloc(0)],
  ['a GIF of a single point', 200, singlePoint],
])('ZUG-01: with %s should know that there is no picture', async (_case, status, body) => {
  answerWith(status, body);

  expect(await downloadPicture(named, network)).toBeNull();
});

it.each([301, 302, 307, 401, 403, 429, 500, 503])(
  'ZUG-01: with status %d should fail and follow nowhere',
  async (status) => {
    answerWith(status, picture, { location: 'https://elsewhere.example.org/' });

    const attempt = downloadPicture(chosen, network);

    await expect(attempt).rejects.toMatchObject({ code: 'unexpected_status' });
    expect(answer).toHaveBeenCalledOnce();
  },
);

it.each([
  ['says nothing', () => undefined],
  [
    'begins and never ends',
    (_request: IncomingMessage, response: ServerResponse) => {
      response.writeHead(200).write('bytes');
    },
  ],
])('ZUG-01: with a provider that %s should give up after ten seconds', async (_case, hang) => {
  const limit = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
  answer.mockImplementation(hang);
  const attempt = downloadPicture(chosen, network);
  await vi.waitFor(() => {
    expect(answer).toHaveBeenCalled();
  });

  limit.abort(new DOMException('Too late', 'TimeoutError'));

  await expect(attempt).rejects.toThrow();
  expect(timeout).toHaveBeenCalledWith(10_000);
  timeout.mockRestore();
});

it('ZUG-01: with more than a picture may have should stop reading', async () => {
  answerWith(200, Buffer.alloc(5 * 1024 * 1024 + 1));

  await expect(downloadPicture(named, network)).rejects.toMatchObject({
    code: 'payload_too_large',
  });
});

it.each([
  ['http://pictures.example.org/', 'not_https'],
  ['file:///etc/passwd', 'not_https'],
  ['https://name:word@pictures.example.org/', 'has_credentials'],
  ['https://127.0.0.1/', 'not_reachable'],
  ['https://2130706433/', 'not_reachable'],
  ['https://169.254.169.254/latest', 'not_reachable'],
  ['https://[::1]/', 'not_reachable'],
  ['https://[::ffff:10.0.0.1]/', 'not_reachable'],
])('ZUG-01: with %s should ask nobody', async (address, code) => {
  answerWith(200, picture);

  const attempt = downloadPicture({ from: 'claim', url: new URL(address) }, network);

  await expect(attempt).rejects.toMatchObject({ code });
  expect(answer).not.toHaveBeenCalled();
});

/** Leaves the name in place, so that it has to be looked up. */
const byName: Network['connect'] = ({ hostname, pathname }, options, answered) =>
  request({ ...options, host: hostname, path: pathname }, answered);

const inside = { address: '10.0.0.5', family: 4 };
const outside = { address: '1.1.1.1', family: 4 };
const itself = { address: '127.0.0.1', family: 4 };
const neighbour = { address: '169.254.169.254', family: 4 };

it.each([
  ['an address inside', [inside]],
  ['one address outside and one inside', [outside, inside]],
  ['no address at all', []],
])('ZUG-01: with a name that leads to %s should not connect', async (_case, found) => {
  answerWith(200, picture);
  const resolve: LookupFunction = (_name, _options, done) => {
    done(null, found);
  };

  const attempt = downloadPicture(named, { connect: byName, lookup: resolve });

  await expect(attempt).rejects.toMatchObject({ code: 'not_reachable' });
  expect(answer).not.toHaveBeenCalled();
});

it('ZUG-01: with an address of the operator in the own network should connect', async () => {
  answerWith(200, picture);
  const connect = vi.fn<Network['connect']>((_url, options, answered) => {
    // Shows whether the way is open, without leaving the machine of the test.
    options.lookup?.('pictures.example.org', {}, (error) => {
      lookedUp(error);
    });
    return network.connect(url, options, answered);
  });
  const lookedUp = vi.fn<(error: Error | null) => void>();
  const resolve: LookupFunction = (_name, _options, done) => {
    done(null, [inside]);
  };

  const bytes = await downloadPicture(chosen, { connect, lookup: resolve });

  expect(bytes).toEqual(picture);
  expect(lookedUp).toHaveBeenCalledExactlyOnceWith(null);
});

it.each([
  ['the machine itself', itself],
  ['its immediate neighbours', neighbour],
])(
  'ZUG-01: with an address of the operator that leads to %s should not connect',
  async (_case, found) => {
    answerWith(200, picture);
    const resolve: LookupFunction = (_name, _options, done) => {
      done(null, [found]);
    };

    const attempt = downloadPicture(chosen, { connect: byName, lookup: resolve });

    await expect(attempt).rejects.toMatchObject({ code: 'not_reachable' });
    expect(answer).not.toHaveBeenCalled();
  },
);

it('ZUG-01: with a number for the machine itself should ask nobody, even for the operator', async () => {
  const attempt = downloadPicture({ ...chosen, url: new URL('https://127.0.0.1/') }, network);

  await expect(attempt).rejects.toMatchObject({ code: 'not_reachable' });
});
