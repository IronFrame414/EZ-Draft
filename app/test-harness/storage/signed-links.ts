// EZD-2202 (AC-EZD-2202-1, -2): what a signed download link was asked for, read without depending on when in a second
// the Storage service signed it.
//
// Why a token alone cannot say: the pinned Storage service (storage-api v1.82.1, dist/internal/auth/jwt.js signJWT)
// builds the token with jose 6.2.3 as `new SignJWT(payload).setIssuedAt()` then `.setExpirationTime('<n>s')`, and
// jose reads the clock separately for each (lib/jwt_claims_set.js: iat = floor(now1 / 1000), exp = floor(now2 / 1000)
// + n). When a second boundary falls between the two reads, exp - iat is n + 1, so a link asked for 900 seconds can
// read 901 (develop run 50532721958). The test therefore records the seconds each link is asked for, at the storage-js
// call, and checks the token only against that ask: exp - iat is the ask or the ask plus one.
type SignFn = (this: unknown, ...args: unknown[]) => unknown;
type FileApiProto = { createSignedUrl: SignFn; createSignedUrls: SignFn };

export type SignedAsks = {
  // The expiresIn of every createSignedUrl call and of every link of a createSignedUrls call, in call order.
  readonly asked: number[];
  restore(): void;
};

// Records every signed download link asked for through supabase-js clients in this test file until restore(); calls
// go through unchanged. storage-js's StorageFileApi prototype is shared by every client and bucket made from the same
// module copy; a client made through @supabase/ssr can load another copy, so pass one client of each kind in use.
type StorageClient = { storage: { from(bucket: string): unknown } };
export function recordSignedAsks(...clients: StorageClient[]): SignedAsks {
  const asked: number[] = [];
  const protos = [...new Set(clients.map((c) => Object.getPrototypeOf(c.storage.from('media')) as FileApiProto))];
  const saved = protos.map((proto) => ({ proto, one: proto.createSignedUrl, many: proto.createSignedUrls }));
  for (const { proto, one, many } of saved) {
    proto.createSignedUrl = function (this: unknown, ...args: unknown[]) {
      asked.push(args[1] as number);
      return one.apply(this, args);
    };
    proto.createSignedUrls = function (this: unknown, ...args: unknown[]) {
      for (let i = 0; i < (args[0] as unknown[]).length; i++) asked.push(args[1] as number);
      return many.apply(this, args);
    };
  }
  return {
    asked,
    restore() {
      for (const { proto, one, many } of saved) {
        proto.createSignedUrl = one;
        proto.createSignedUrls = many;
      }
    },
  };
}

// exp - iat of a signed link's token.
export function signedLinkSpan(url: string): number {
  const token = new URL(url).searchParams.get('token') ?? '';
  const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
    iat: number;
    exp: number;
  };
  return claims.exp - claims.iat;
}

// True when a token's span is what the service makes for that ask: the ask, or the ask plus one when a second
// boundary fell between its two clock reads.
export function spanFitsAsk(span: number, ask: number): boolean {
  return span === ask || span === ask + 1;
}
