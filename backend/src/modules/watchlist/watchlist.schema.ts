// Model: validation rules for data coming into watchlist.
import { looksLikeAccountNumber } from '@blp/shared';
import { z } from 'zod';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const noAccount = (s: string) => !looksLikeAccountNumber(s);

export const fields = {
  borrowerName: z.string().trim().min(2, 'Write the borrower name').max(200).refine(noAccount, 'Do not enter account numbers'),
  amount: z.number().positive('Amount must be more than 0'),
  daysOverdue: z.number().int().min(0).max(10000).nullable().optional(),
  nextAction: z.string().trim().max(300).refine(noAccount, 'Do not enter account numbers').nullable().optional(),
  nextActionDate: isoDate.nullable().optional(),
};
