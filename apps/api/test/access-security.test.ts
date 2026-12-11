import { describe, expect, it } from 'vitest';
import { parseAccessList } from '../src/auth/access-list';
import { skuOf } from '../src/database/seed-demo';
import { rateLimit } from '../src/security/hardening';

describe('access-emails.txt', () => {
  it('reads emails, roles and branch codes, ignores comments, reports bad lines', () => {
    const { list, errors } = parseAccessList(
      ['# comment', 'Ali@Gmail.com', 'aysel@gmail.com manager NRM', 'kamran@gmail.com employee ysl', 'not-an-email', ''].join('\n'),
    );
    expect([...list.keys()]).toEqual(['ali@gmail.com', 'aysel@gmail.com', 'kamran@gmail.com']);
    expect(list.get('aysel@gmail.com')).toMatchObject({ branchCode: 'NRM' });
    expect(errors.length).toBe(1);
  });
});

describe('readable SKUs', () => {
  it('transliterates Azerbaijani letters and adds the size', () => {
    expect(skuOf('Final günəbaxan yağı', '1 l')).toBe('FINAL-GUNEBAXAN-YAGI-1L');
    expect(skuOf('Şəki çörəyi', '600 g')).toBe('SEKI-COREYI-600G');
    expect(skuOf('Kahı', '1 pcs')).toBe('KAHI');
  });
});

describe('rate limit', () => {
  it('answers 429 after the limit', () => {
    const mw = rateLimit({ name: 't', windowMs: 60_000, max: 2 });
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) {
      let code = 200;
      const res: any = { setHeader() {}, status(c: number) { code = c; return { json() {} }; } };
      mw({ ip: '1.2.3.4' } as any, res, () => undefined);
      codes.push(code);
    }
    expect(codes).toEqual([200, 200, 429]);
  });
});
