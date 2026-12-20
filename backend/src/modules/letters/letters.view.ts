// View: how letters data is shaped for answers (DTOs, pages, documents).
import { formatMemoNumber, memoPeriod, toEthiopian } from '@blp/shared';
import { type Trx } from '../../db/knex';
import { bankTimezone } from '../../lib/bank';
import { todayIn } from '../../lib/dates';
import { memoFormatOf, signerIdentity } from './letters.service';

export async function profileDto(trx: Trx, userId: string) {
  const en = await signerIdentity(trx, userId, 'en');
  const p = en.profile;
  const tz = await bankTimezone(trx, (await trx('users').where('id', userId).first('bank_id')).bankId);
  const today = todayIn(tz);
  const g = Number(today.slice(0, 4));
  const e = toEthiopian(today).year;
  const format = memoFormatOf(p);
  const counter = await trx('memo_counters')
    .where({ user_id: userId, period: memoPeriod(format, g, e) })
    .first('last_seq');
  return {
    nameOnLetter: p?.nameOnLetter ?? null,
    titleOnLetter: p?.titleOnLetter ?? null,
    titleOnLetterAm: p?.titleOnLetterAm ?? null,
    memoPrefix: p?.memoPrefix ?? '',
    memoFormat: format,
    closingEn: p?.closingEn ?? 'Yours sincerely,',
    closingAm: p?.closingAm ?? 'ከሰላምታ ጋር',
    letterheadTop: p?.letterheadTop ?? 150,
    hasSignature: !!p?.signatureFileId,
    hasStamp: !!p?.stampFileId,
    hasLetterhead: !!p?.letterheadFileId,
    imageVersions: {
      signature: p?.signatureFileId?.slice(0, 8) ?? null,
      stamp: p?.stampFileId?.slice(0, 8) ?? null,
      letterhead: p?.letterheadFileId?.slice(0, 8) ?? null,
    },
    defaults: { name: en.name, title: en.defaultTitle },
    nextMemoNumber: formatMemoNumber(format, { prefix: p?.memoPrefix ?? '', seq: (counter?.lastSeq ?? 0) + 1, year: g, eyear: e }),
  };
}
